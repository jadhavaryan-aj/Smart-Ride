import { rateLimits } from '@/config/rules';
import {
  APPLICATION_REF_PATTERN,
  DOCUMENT_TYPES,
  MAX_DOCUMENT_BYTES,
  TRACK_NOT_FOUND_MESSAGE,
  contactMatches,
  generateApplicationRef,
  stageOf,
} from '@/lib/applications';
import { ApiError, errors } from '@/lib/errors';
import { summarizeImpact, type ImpactRecord } from '@/lib/impact';
import { can } from '@/lib/permissions';
import { sanitizeLine, sanitizePhone, sanitizeText } from '@/lib/sanitize';
import {
  applicantDetailsSchema,
  manualVerificationSchema,
  preferencesSchema,
  profileSchema,
  zodFieldErrors,
} from '@/lib/validation';
import { shortName } from '@/utils/format';
import type { ProfileService, VerificationService } from '@/types/api';
import type { Page, Review } from '@/types/domain';
import { appendAudit, pushNotification } from './actions';
import type { LocalContext } from './context';
import { forbid } from './context';
import { randomCode } from './crypto';
import type { VerificationRecord } from './db';

const AVATAR_PATTERN = /^(data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+|https:\/\/[^\s]+)$/;
const MAX_AVATAR_CHARS = 300_000;

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(errors.validation('That image could not be read.'));
    reader.readAsDataURL(file);
  });
}

export function createProfileService(ctx: LocalContext): ProfileService {
  return {
    async getMe() {
      await ctx.gate();
      return ctx.query(({ v, me }) => {
        if (!me) throw errors.unauthenticated();
        return v.selfProfile(me);
      });
    },

    async getPublic(userId) {
      await ctx.gate();
      return ctx.query(({ v, me, actor }) => {
        if (!me) throw errors.unauthenticated();
        const decision = can(actor, 'ride.view');
        if (!decision.allowed && me.id !== userId) throw forbid(decision);
        return v.publicProfile(userId);
      });
    },

    async updateMe(patch) {
      await ctx.gate();
      const { avatarUrl, ...rest } = patch;
      const parsed = profileSchema.partial().safeParse(rest);
      if (!parsed.success) throw errors.validation('Please check the highlighted fields.', zodFieldErrors(parsed.error));
      if (avatarUrl !== undefined && avatarUrl !== null) {
        if (!AVATAR_PATTERN.test(avatarUrl) || avatarUrl.length > MAX_AVATAR_CHARS) {
          throw errors.validation('Choose a PNG, JPEG or WebP image under 200 KB.');
        }
      }
      const values = parsed.data;
      ctx.mutate(({ me, actor }) => {
        if (!me) throw errors.unauthenticated();
        const decision = can(actor, 'profile.edit', { ownerId: me.id });
        if (!decision.allowed) throw forbid(decision);
        if (values.fullName !== undefined) me.fullName = sanitizeLine(values.fullName, 60);
        if (values.phone !== undefined) me.phone = sanitizePhone(values.phone);
        if (values.department !== undefined) me.department = values.department ? sanitizeLine(values.department, 80) : null;
        if (values.year !== undefined) me.year = values.year;
        if (values.bio !== undefined) me.bio = values.bio ? sanitizeText(values.bio, 280) : null;
        if (values.gender !== undefined) me.gender = values.gender;
        if (avatarUrl !== undefined) me.avatarUrl = avatarUrl;
      });
      return ctx.query(({ v, me }) => v.selfProfile(me!));
    },

    async updatePreferences(patch) {
      await ctx.gate();
      const parsed = preferencesSchema.partial().safeParse(patch);
      if (!parsed.success) throw errors.validation('Please check your preferences.', zodFieldErrors(parsed.error));
      ctx.mutate(({ me, actor }) => {
        if (!me) throw errors.unauthenticated();
        const decision = can(actor, 'profile.edit', { ownerId: me.id });
        if (!decision.allowed) throw forbid(decision);
        me.preferences = { ...me.preferences, ...parsed.data };
      });
      return ctx.query(({ v, me }) => v.selfProfile(me!));
    },

    async uploadAvatar(file) {
      await ctx.gate();
      ctx.requireMe();
      if (!file.type.startsWith('image/')) throw errors.validation('Please choose an image file.');
      const dataUrl = await readAsDataUrl(file);
      if (!AVATAR_PATTERN.test(dataUrl) || dataUrl.length > MAX_AVATAR_CHARS) {
        throw errors.validation('Choose a PNG, JPEG or WebP image under 200 KB.');
      }
      return dataUrl;
    },

    async getImpact() {
      await ctx.gate();
      return ctx.query(({ d, me }) => {
        if (!me) throw errors.unauthenticated();
        const records: ImpactRecord[] = [];
        for (const ride of d.rides) {
          if (ride.status !== 'completed') continue;
          if (ride.driverId === me.id) {
            const riders = d.passengers.filter((p) => p.rideId === ride.id && p.status === 'dropped_off');
            if (riders.length === 0) continue;
            records.push({
              departAt: ride.departAt,
              distanceKm: ride.distanceKm,
              vehicleType: ride.vehicleType,
              seatsShared: riders.reduce((sum, p) => sum + p.seats, 0),
              role: 'driver',
            });
          } else {
            const mine = d.passengers.find((p) => p.rideId === ride.id && p.passengerId === me.id && p.status === 'dropped_off');
            if (!mine) continue;
            records.push({
              departAt: ride.departAt,
              distanceKm: ride.distanceKm,
              vehicleType: ride.vehicleType,
              seatsShared: mine.seats,
              role: 'passenger',
            });
          }
        }
        return summarizeImpact(records, ctx.now());
      });
    },

    async listReviews(userId, page, pageSize): Promise<Page<Review>> {
      await ctx.gate();
      return ctx.query(({ d, me }) => {
        if (!me) throw errors.unauthenticated();
        const all = d.ratings
          .filter((rating) => rating.rateeId === userId && rating.review)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        const items = all.slice((page - 1) * pageSize, page * pageSize).map((rating) => {
          const rater = d.profiles.find((p) => p.id === rating.raterId);
          return {
            id: rating.id,
            stars: rating.stars,
            review: rating.review,
            createdAt: rating.createdAt,
            raterName: rater ? shortName(rater.fullName) : 'Member',
            raterAvatarUrl: rater?.avatarUrl ?? null,
          };
        });
        return { items, total: all.length, page, pageSize, hasMore: page * pageSize < all.length };
      });
    },
  };
}

/** Same checks as the private bucket: image types only, and small. */
function checkDocument(file: Blob): void {
  if (!(DOCUMENT_TYPES as readonly string[]).includes(file.type)) throw errors.validation('Choose a JPEG, PNG or WebP photo of your ID.');
  if (file.size === 0) throw errors.validation('That photo looks empty. Please choose another one.');
  if (file.size > MAX_DOCUMENT_BYTES) throw errors.validation('That photo is too large — try one under 2 MB.');
}

function newRef(d: { verifications: Array<{ applicationRef: string | null }> }): string {
  return generateApplicationRef(new Set(d.verifications.flatMap((v) => (v.applicationRef ? [v.applicationRef] : []))));
}

export function createVerificationService(ctx: LocalContext): VerificationService {
  const mine = (): VerificationRecord => {
    const userId = ctx.requireMe();
    return ctx.query(({ d }) => {
      const record = d.verifications.find((v) => v.userId === userId);
      if (!record) throw errors.notFound('Verification');
      return record;
    });
  };
  const publicView = (record: VerificationRecord) => {
    const { code: _code, codeExpiresAt: _expires, ...rest } = record;
    return rest;
  };

  const settle = (status: 'verified', method: VerificationRecord['method']) =>
    ctx.mutate(({ d, me, now, emit }) => {
      if (!me) throw errors.unauthenticated();
      const record = d.verifications.find((v) => v.userId === me.id)!;
      record.status = status;
      record.method = method;
      record.reviewedAt = now.toISOString();
      record.updatedAt = record.reviewedAt;
      record.rejectionReason = null;
      record.code = null;
      record.codeExpiresAt = null;
      me.verificationStatus = status;
      pushNotification(d, emit, now, {
        userId: me.id,
        type: 'verification_update',
        title: 'Campus account verified',
        body: 'You can now find rides, offer rides and message drivers.',
      });
      return publicView(record);
    });

  return {
    async getMine() {
      await ctx.gate();
      return publicView(mine());
    },

    async sendCode() {
      await ctx.gate();
      const record = mine();
      if (!record.isCampusEmail) {
        throw errors.validation('Your email is not a campus address. Submit your ID for manual review instead.');
      }
      ctx.limiter.assert(`verify-code:${record.userId}`, { max: 5, windowMs: 60_000 });
      const code = randomCode();
      ctx.mutate(({ d, now }) => {
        const stored = d.verifications.find((v) => v.userId === record.userId)!;
        stored.code = code;
        stored.codeExpiresAt = new Date(now.getTime() + 15 * 60_000).toISOString();
      });
      // In production the code is emailed; in demo mode it is returned so it can be shown on screen.
      return { demoCode: code };
    },

    async confirmCode(code) {
      await ctx.gate();
      const record = mine();
      ctx.limiter.assert(`verify-attempt:${record.userId}`, rateLimits.login);
      if (!record.code || !record.codeExpiresAt || new Date(record.codeExpiresAt) < ctx.now()) {
        throw errors.validation('That code has expired. Send a new one.');
      }
      if (record.code !== code.trim()) throw errors.validation('That code is not correct.', { code: 'That code is not correct.' });
      return settle('verified', 'campus_email');
    },

    async submitManualReview(input) {
      await ctx.gate();
      const parsed = manualVerificationSchema.safeParse(input);
      if (!parsed.success) throw errors.validation('Please check the highlighted fields.', zodFieldErrors(parsed.error));
      const userId = ctx.requireMe();
      return ctx.mutate(({ d, me, now }) => {
        if (!me || me.id !== userId) throw errors.unauthenticated();
        const record = d.verifications.find((v) => v.userId === userId)!;
        if (record.status === 'verified') throw errors.conflict('Your account is already verified.');
        record.method = 'manual_review';
        record.status = 'pending';
        record.reviewRequested = true;
        record.studentIdRef = sanitizeLine(parsed.data.studentIdRef, 30);
        record.note = parsed.data.note ? sanitizeText(parsed.data.note, 300) : null;
        record.rejectionReason = null;
        record.rejectionCode = null;
        record.reviewStartedAt = null;
        record.submittedAt = now.toISOString();
        record.applicationRef ??= newRef(d);
        record.updatedAt = now.toISOString();
        me.verificationStatus = 'pending';
        return publicView(record);
      });
    },

    async submitApplication(input) {
      await ctx.gate();
      const parsed = applicantDetailsSchema.safeParse({
        fullName: input.fullName,
        studentIdRef: input.studentIdRef,
        dateOfBirth: input.dateOfBirth ?? '',
        note: input.note,
      });
      if (!parsed.success) throw errors.validation('Please check the highlighted fields.', zodFieldErrors(parsed.error));
      checkDocument(input.document);
      const userId = ctx.requireMe();
      ctx.limiter.assert(`application:${userId}`, rateLimits.application);
      return ctx.mutate(({ d, me, now, emit }) => {
        if (!me || me.id !== userId) throw errors.unauthenticated();
        const record = d.verifications.find((v) => v.userId === userId)!;
        if (record.status === 'verified') throw errors.conflict('Your account is already verified.');
        record.method = 'manual_review';
        record.status = 'pending';
        record.reviewRequested = true;
        record.studentIdRef = sanitizeLine(parsed.data.studentIdRef, 30);
        record.note = parsed.data.note ? sanitizeText(parsed.data.note, 300) : null;
        record.applicantName = sanitizeLine(parsed.data.fullName, 80);
        record.applicantDob = parsed.data.dateOfBirth || null;
        record.hasDocument = true;
        record.ocrUsed = Boolean(input.ocrUsed);
        record.rejectionReason = null;
        record.rejectionCode = null;
        record.reviewStartedAt = null;
        record.submittedAt = now.toISOString();
        record.updatedAt = record.submittedAt;
        record.applicationRef ??= newRef(d);
        me.verificationStatus = 'pending';
        appendAudit(d, now, me.id, 'verification.submitted', me.id, record.applicationRef);
        pushNotification(d, emit, now, {
          userId: me.id,
          type: 'verification_update',
          title: 'Application submitted',
          body: `Your application ${record.applicationRef} is with an administrator. You can follow it any time from the Track page.`,
          data: { applicationRef: record.applicationRef },
        });
        return publicView(record);
      });
    },

    async reuploadDocument(document) {
      await ctx.gate();
      checkDocument(document);
      const userId = ctx.requireMe();
      ctx.limiter.assert(`application:${userId}`, rateLimits.application);
      return ctx.mutate(({ d, me, now, emit }) => {
        if (!me || me.id !== userId) throw errors.unauthenticated();
        const record = d.verifications.find((v) => v.userId === userId)!;
        if (!record.applicationRef || record.status !== 'rejected') throw errors.validation('There is no application waiting for a new document.');
        record.hasDocument = true;
        record.status = 'pending';
        record.reviewRequested = true;
        record.rejectionReason = null;
        record.rejectionCode = null;
        record.reviewStartedAt = null;
        record.submittedAt = now.toISOString();
        record.updatedAt = record.submittedAt;
        me.verificationStatus = 'pending';
        appendAudit(d, now, me.id, 'verification.reuploaded', me.id, record.applicationRef);
        pushNotification(d, emit, now, {
          userId: me.id,
          type: 'verification_update',
          title: 'New document received',
          body: `Thanks — application ${record.applicationRef} is back with an administrator.`,
          data: { applicationRef: record.applicationRef },
        });
        return publicView(record);
      });
    },

    async track({ ref, contact }) {
      await ctx.gate();
      const applicationRef = ref.trim().toUpperCase();
      if (!APPLICATION_REF_PATTERN.test(applicationRef) || contact.trim().length < 5) {
        throw errors.validation('Enter your Application ID (like SR-ABCD2345) and the email or phone number you applied with.');
      }
      ctx.limiter.assert('track', rateLimits.track);
      ctx.limiter.assert(`track:${applicationRef}`, { max: 10, windowMs: 3_600_000 });
      const found = ctx.query(({ d }) => {
        const record = d.verifications.find((v) => v.applicationRef === applicationRef);
        const profile = record ? d.profiles.find((p) => p.id === record.userId) : undefined;
        return record && profile && contactMatches(contact, profile) ? record : null;
      });
      // One answer for "no such ID" and "wrong contact", so the page never reveals which applications exist.
      if (!found) throw new ApiError('not_found', TRACK_NOT_FOUND_MESSAGE);
      return {
        applicationRef,
        stage: stageOf(found) ?? 'submitted',
        submittedAt: found.submittedAt,
        updatedAt: found.updatedAt,
        reviewStartedAt: found.reviewStartedAt,
        reviewedAt: found.reviewedAt,
        rejectionCode: found.rejectionCode,
        rejectionReason: found.rejectionReason,
        canReupload: found.status === 'rejected',
      };
    },

    async demoVerify() {
      await ctx.gate();
      mine();
      return settle('verified', 'demo');
    },
  };
}
