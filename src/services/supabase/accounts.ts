import type { AuthError } from '@supabase/supabase-js';
import { rateLimits } from '@/config/rules';
import { ApiError, errors } from '@/lib/errors';
import { summarizeImpact, type ImpactRecord } from '@/lib/impact';
import { sanitizeLine, sanitizePhone, sanitizeText } from '@/lib/sanitize';
import { manualVerificationSchema, preferencesSchema, profileSchema, signUpSchema, zodFieldErrors } from '@/lib/validation';
import type { AuthService, ProfileService, VerificationService } from '@/types/api';
import type { Page, Profile, Review, VehicleType } from '@/types/domain';
import { assertUuid, rpc, unwrap, unwrapPage, type SupabaseContext } from './db';
import { toApiError } from './errors';
import {
  toProfile,
  toPublicProfile,
  toReview,
  toVerification,
  type PreferencesRow,
  type ProfileRow,
  type PublicProfileRow,
  type ReviewRow,
  type VerificationRow,
} from './rows';

/* -------------------------------------------------------------------- auth */

function originUrl(path: string): string | undefined {
  return typeof window === 'undefined' ? undefined : `${window.location.origin}${path}`;
}

function toAuthError(error: AuthError): ApiError {
  const message = error.message.toLowerCase();
  switch (error.code) {
    case 'invalid_credentials':
      return new ApiError('unauthenticated', 'Incorrect email or password.');
    case 'email_not_confirmed':
      return new ApiError('unauthenticated', 'Please confirm your email address first — check your inbox for the link.');
    case 'user_already_exists':
    case 'email_exists':
      return errors.conflict('An account with this email already exists. Try signing in instead.');
    case 'weak_password':
      return errors.validation('Choose a stronger password: at least 8 characters with a letter and a number.');
    case 'signup_disabled':
    case 'email_provider_disabled':
      return errors.validation('New sign-ups are switched off right now.');
    case 'over_request_rate_limit':
    case 'over_email_send_rate_limit':
    case 'over_sms_send_rate_limit':
      return errors.rateLimited(60_000);
    default:
      break;
  }
  if (message.includes('invalid login credentials')) return new ApiError('unauthenticated', 'Incorrect email or password.');
  if (message.includes('email not confirmed')) return new ApiError('unauthenticated', 'Please confirm your email address first — check your inbox for the link.');
  if (error.status === 429) return errors.rateLimited(60_000);
  return toApiError(error);
}

export function createAuthService(ctx: SupabaseContext): AuthService {
  const { client } = ctx;
  return {
    async getSession() {
      const { data, error } = await client.auth.getSession();
      if (error) throw toApiError(error);
      return data.session ? { userId: data.session.user.id } : null;
    },

    async signUp(input) {
      ctx.limiter.assert('signup', rateLimits.signUp);
      const parsed = signUpSchema.safeParse(input);
      if (!parsed.success) throw errors.validation('Please check the highlighted fields.', zodFieldErrors(parsed.error));
      const values = parsed.data;
      const { data, error } = await client.auth.signUp({
        email: values.email,
        password: values.password,
        options: {
          data: { full_name: sanitizeLine(values.fullName, 60), role: values.role, phone: sanitizePhone(values.phone) },
          emailRedirectTo: originUrl('/verify'),
        },
      });
      if (error) throw toAuthError(error);
      // With e-mail confirmation on, Supabase answers "success" for an address that already has an account
      // (to avoid leaking who is registered) — but returns a user with no identities.
      if (data.user && data.user.identities && data.user.identities.length === 0) {
        throw errors.conflict('An account with this email already exists. Try signing in instead.');
      }
      return {
        session: data.session ? { userId: data.session.user.id } : null,
        needsEmailConfirmation: !data.session,
      };
    },

    async signIn(email, password) {
      const normalized = email.trim().toLowerCase();
      ctx.limiter.assert(`login:${normalized}`, rateLimits.login);
      const { data, error } = await client.auth.signInWithPassword({ email: normalized, password });
      if (error) throw toAuthError(error);
      return { userId: data.user.id };
    },

    async signOut() {
      const { error } = await client.auth.signOut();
      if (error) throw toApiError(error);
    },

    async requestPasswordReset(email) {
      ctx.limiter.assert('password-reset', rateLimits.login);
      const { error } = await client.auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: originUrl('/login') });
      // Never reveal whether the address has an account; only surface throttling and outages.
      if (error && (error.status === 429 || error.status === undefined || error.status >= 500)) throw toAuthError(error);
    },

    onAuthStateChange(listener) {
      // Supabase also fires for token refreshes and tab re-focus; only a change of *who* is signed in matters here.
      let current: string | null | undefined;
      const { data } = client.auth.onAuthStateChange((event, session) => {
        const next = session?.user.id ?? null;
        if (event === 'INITIAL_SESSION') {
          current = next;
          return;
        }
        if (next === current) return;
        current = next;
        // supabase-js must not be re-entered from inside this callback, so hand off to the next tick.
        setTimeout(() => listener(next ? { userId: next } : null), 0);
      });
      return () => data.subscription.unsubscribe();
    },
  };
}

/* ----------------------------------------------------------------- profile */

const AVATAR_PATTERN = /^(data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+|https:\/\/[^\s]+)$/;
const MAX_AVATAR_CHARS = 300_000;
const MAX_AVATAR_BYTES = 200 * 1024;
const AVATAR_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(errors.validation('That image could not be read.'));
    reader.readAsDataURL(file);
  });
}

interface ImpactDriverRow {
  departs_at: string;
  distance_km: number | string;
  vehicle_type: VehicleType;
  ride_passengers: Array<{ seats: number; status: string }>;
}

interface ImpactPassengerRow {
  seats: number;
  rides: { departs_at: string; distance_km: number | string; vehicle_type: VehicleType };
}

export function createProfileService(ctx: SupabaseContext): ProfileService {
  const { client } = ctx;

  async function loadMe(): Promise<Profile> {
    const id = await ctx.requireUserId();
    const [profile, preferences, stats] = await Promise.all([
      unwrap<ProfileRow | null>(client.from('profiles').select('*').eq('id', id).maybeSingle()),
      unwrap<PreferencesRow | null>(client.from('user_preferences').select('*').eq('user_id', id).maybeSingle()),
      unwrap<Pick<PublicProfileRow, 'rides_offered' | 'rides_joined' | 'rides_completed'> | null>(
        client.from('public_profiles').select('rides_offered, rides_joined, rides_completed').eq('id', id).maybeSingle(),
      ),
    ]);
    // A session without a profile row means the account was removed — treat it as signed out.
    if (!profile) throw errors.unauthenticated();
    return toProfile(profile, preferences ?? undefined, stats ?? undefined);
  }

  return {
    getMe: loadMe,

    async getPublic(userId) {
      assertUuid(userId, 'That member');
      const row = await unwrap<PublicProfileRow | null>(client.from('public_profiles').select('*').eq('id', userId).maybeSingle());
      if (!row) throw errors.notFound('That member');
      return toPublicProfile(row);
    },

    async updateMe(patch) {
      const id = await ctx.requireUserId();
      const { avatarUrl, ...rest } = patch;
      const parsed = profileSchema.partial().safeParse(rest);
      if (!parsed.success) throw errors.validation('Please check the highlighted fields.', zodFieldErrors(parsed.error));
      if (avatarUrl !== undefined && avatarUrl !== null && (!AVATAR_PATTERN.test(avatarUrl) || avatarUrl.length > MAX_AVATAR_CHARS)) {
        throw errors.validation('Choose a PNG, JPEG or WebP image under 200 KB.');
      }
      const values = parsed.data;
      const update: Record<string, unknown> = {};
      if (values.fullName !== undefined) update.full_name = sanitizeLine(values.fullName, 60);
      if (values.phone !== undefined) update.phone = sanitizePhone(values.phone);
      if (values.department !== undefined) update.department = values.department ? sanitizeLine(values.department, 80) : null;
      if (values.year !== undefined) update.year = values.year;
      if (values.bio !== undefined) update.bio = values.bio ? sanitizeText(values.bio, 280) : null;
      if (values.gender !== undefined) update.gender = values.gender;
      if (avatarUrl !== undefined) update.avatar_url = avatarUrl;
      if (Object.keys(update).length > 0) {
        const updated = await unwrap<Array<{ id: string }>>(client.from('profiles').update(update).eq('id', id).select('id'));
        if (updated.length === 0) throw errors.forbidden('Your account is suspended. Contact campus support.');
      }
      return loadMe();
    },

    async updatePreferences(patch) {
      const id = await ctx.requireUserId();
      const parsed = preferencesSchema.partial().safeParse(patch);
      if (!parsed.success) throw errors.validation('Please check your preferences.', zodFieldErrors(parsed.error));
      const p = parsed.data;
      const update: Record<string, unknown> = {};
      if (p.preferredTravelTime !== undefined) update.preferred_travel_time = p.preferredTravelTime;
      if (p.preferredRideType !== undefined) update.preferred_ride_type = p.preferredRideType;
      if (p.genderPreference !== undefined) update.gender_preference = p.genderPreference;
      if (p.genderPreferenceEnabled !== undefined) update.gender_preference_enabled = p.genderPreferenceEnabled;
      if (p.smoking !== undefined) update.smoking = p.smoking;
      if (p.music !== undefined) update.music = p.music;
      if (p.showDepartment !== undefined) update.show_department = p.showDepartment;
      if (Object.keys(update).length > 0) {
        const updated = await unwrap<Array<{ user_id: string }>>(client.from('user_preferences').update(update).eq('user_id', id).select('user_id'));
        if (updated.length === 0) throw errors.forbidden('Your account is suspended. Contact campus support.');
      }
      return loadMe();
    },

    async uploadAvatar(file) {
      const id = await ctx.requireUserId();
      const extension = AVATAR_TYPES[file.type];
      if (!extension) throw errors.validation('Choose a PNG, JPEG or WebP image.');
      if (file.size > MAX_AVATAR_BYTES) throw errors.validation('Choose a PNG, JPEG or WebP image under 200 KB.');
      // Prefer the public `avatars` bucket (members can only write inside their own folder — see the RLS migration).
      const path = `${id}/${Date.now()}.${extension}`;
      const { error } = await client.storage.from('avatars').upload(path, file, { contentType: file.type, upsert: false });
      if (!error) return client.storage.from('avatars').getPublicUrl(path).data.publicUrl;
      // No bucket on this project: store the small image inline instead (profiles.avatar_url allows it).
      const dataUrl = await readAsDataUrl(file);
      if (!AVATAR_PATTERN.test(dataUrl) || dataUrl.length > MAX_AVATAR_CHARS) throw errors.validation('Choose a PNG, JPEG or WebP image under 200 KB.');
      return dataUrl;
    },

    async getImpact() {
      const id = await ctx.requireUserId();
      const [driven, ridden] = await Promise.all([
        unwrap<ImpactDriverRow[]>(
          client
            .from('rides')
            .select('departs_at, distance_km, vehicle_type, ride_passengers(seats, status)')
            .eq('driver_id', id)
            .eq('status', 'completed')
            .order('departs_at', { ascending: false })
            .limit(500),
        ),
        unwrap<ImpactPassengerRow[]>(
          client
            .from('ride_passengers')
            .select('seats, rides!inner(departs_at, distance_km, vehicle_type, status)')
            .eq('passenger_id', id)
            .eq('status', 'dropped_off')
            .eq('rides.status', 'completed')
            .limit(500),
        ),
      ]);

      const records: ImpactRecord[] = [];
      for (const ride of driven) {
        const riders = ride.ride_passengers.filter((p) => p.status === 'dropped_off');
        if (riders.length === 0) continue;
        records.push({
          departAt: ride.departs_at,
          distanceKm: Number(ride.distance_km),
          vehicleType: ride.vehicle_type,
          seatsShared: riders.reduce((sum, p) => sum + p.seats, 0),
          role: 'driver',
        });
      }
      for (const seat of ridden) {
        records.push({
          departAt: seat.rides.departs_at,
          distanceKm: Number(seat.rides.distance_km),
          vehicleType: seat.rides.vehicle_type,
          seatsShared: seat.seats,
          role: 'passenger',
        });
      }
      return summarizeImpact(records, new Date());
    },

    async listReviews(userId, page, pageSize): Promise<Page<Review>> {
      assertUuid(userId, 'That member');
      const from = (page - 1) * pageSize;
      const { rows, count } = await unwrapPage<ReviewRow>(
        client
          .from('public_reviews')
          .select('*', { count: 'exact' })
          .eq('ratee_id', userId)
          .order('created_at', { ascending: false })
          .range(from, from + pageSize - 1),
      );
      return { items: rows.map(toReview), total: count, page, pageSize, hasMore: page * pageSize < count };
    },
  };
}

/* ------------------------------------------------------------ verification */

export function createVerificationService(ctx: SupabaseContext): VerificationService {
  const { client } = ctx;

  async function mine() {
    const id = await ctx.requireUserId();
    const row = await unwrap<VerificationRow | null>(client.from('campus_verifications').select('*').eq('user_id', id).maybeSingle());
    if (!row) throw errors.notFound('Verification');
    return row;
  }

  return {
    async getMine() {
      return toVerification(await mine());
    },

    async sendCode() {
      const verification = await mine();
      if (!verification.is_campus_email) {
        throw errors.validation('Your email is not a campus address. Submit your ID for manual review instead.');
      }
      ctx.limiter.assert(`verify-code:${verification.user_id}`, { max: 5, windowMs: 60_000 });
      const profile = await unwrap<{ email: string } | null>(client.from('profiles').select('email').eq('id', verification.user_id).maybeSingle());
      if (!profile) throw errors.unauthenticated();
      const { error } = await client.auth.resend({ type: 'signup', email: profile.email, options: { emailRedirectTo: originUrl('/verify') } });
      if (error) throw toAuthError(error);
      // The confirmation link is delivered by email — nothing to show on screen.
      return {};
    },

    async confirmCode() {
      // Supabase verifies campus addresses through the emailed link (handled by Auth + a database trigger),
      // so there is no code to type. The demo backend uses codes instead.
      throw errors.validation('Open the confirmation link we emailed you to verify this address.');
    },

    async submitManualReview(input) {
      const parsed = manualVerificationSchema.safeParse(input);
      if (!parsed.success) throw errors.validation('Please check the highlighted fields.', zodFieldErrors(parsed.error));
      const row = await rpc<VerificationRow>(client, 'submit_manual_review', {
        p_student_id_ref: parsed.data.studentIdRef,
        p_note: parsed.data.note ? sanitizeText(parsed.data.note, 300) : null,
      });
      return toVerification(row);
    },

    async demoVerify() {
      return toVerification(await rpc<VerificationRow>(client, 'demo_verify_me'));
    },
  };
}
