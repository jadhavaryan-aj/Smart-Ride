import { emailDomain, isCampusEmail } from '@/config/campus';
import { rateLimits } from '@/config/rules';
import { ApiError, errors } from '@/lib/errors';
import { sanitizeLine, sanitizePhone } from '@/lib/sanitize';
import { signUpSchema, zodFieldErrors } from '@/lib/validation';
import { uid } from '@/utils/ids';
import type { AuthService, SignUpInput } from '@/types/api';
import type { ProfileRecord, VerificationRecord } from './db';
import type { LocalContext } from './context';
import { hashPassword, randomCode, randomHex } from './crypto';

export const DEFAULT_PREFERENCES: ProfileRecord['preferences'] = {
  preferredTravelTime: 'morning',
  preferredRideType: 'any',
  genderPreference: 'any',
  genderPreferenceEnabled: false,
  smoking: 'no_smoking',
  music: 'any',
  showDepartment: true,
};

export function createAuthService(
  ctx: LocalContext,
  hash = hashPassword,
  matches = async (password: string, salt: string, digest: string) => (await hash(password, salt)) === digest,
  manualReview = false,
): AuthService {
  return {
    async getSession() {
      await ctx.gate();
      const userId = ctx.session.get();
      if (!userId) return null;
      const exists = ctx.db.read((d) => d.users.some((user) => user.id === userId));
      return exists ? { userId } : null;
    },

    async signUp(input: SignUpInput) {
      await ctx.gate();
      ctx.limiter.assert('signup', rateLimits.signUp);
      const parsed = signUpSchema.safeParse(input);
      if (!parsed.success) throw errors.validation('Please check the highlighted fields.', zodFieldErrors(parsed.error));
      const values = parsed.data;
      const salt = randomHex();
      const passwordHash = await hash(values.password, salt);
      const userId = uid();
      const campusEmail = isCampusEmail(values.email);

      ctx.mutate(({ d, now }) => {
        if (d.users.some((user) => user.email === values.email)) {
          throw errors.conflict('An account with this email already exists. Try signing in instead.');
        }
        const created = now.toISOString();
        d.users.push({ id: userId, email: values.email, passwordHash, salt, createdAt: created });
        d.profiles.push({
          id: userId,
          fullName: sanitizeLine(values.fullName, 60),
          email: values.email,
          phone: sanitizePhone(values.phone),
          role: values.role,
          department: null,
          year: null,
          avatarUrl: null,
          bio: null,
          gender: 'undisclosed',
          // Never silently verified: a campus address still has to confirm it can receive mail.
          verificationStatus: 'pending',
          accountStatus: 'active',
          ratingAvg: 0,
          ratingCount: 0,
          memberSince: created,
          isDemo: false,
          preferences: { ...DEFAULT_PREFERENCES },
        });
        const verification: VerificationRecord = {
          id: uid(),
          userId,
          method: campusEmail && !manualReview ? 'campus_email' : 'manual_review',
          status: 'pending',
          emailDomain: emailDomain(values.email),
          isCampusEmail: campusEmail,
          reviewRequested: false,
          studentIdRef: null,
          note: null,
          rejectionReason: null,
          reviewedAt: null,
          createdAt: created,
          updatedAt: created,
          applicationRef: null,
          submittedAt: null,
          reviewStartedAt: null,
          applicantName: null,
          applicantDob: null,
          hasDocument: false,
          ocrUsed: false,
          rejectionCode: null,
          tags: [],
          code: campusEmail && !manualReview ? randomCode() : null,
          codeExpiresAt: campusEmail && !manualReview ? new Date(now.getTime() + 15 * 60_000).toISOString() : null,
        };
        d.verifications.push(verification);
      });

      ctx.session.set(userId);
      return { session: { userId }, needsEmailConfirmation: false };
    },

    async signIn(email, password) {
      await ctx.gate();
      const normalized = email.trim().toLowerCase();
      ctx.limiter.assert(`login:${normalized}`, rateLimits.login);
      const user = ctx.db.read((d) => d.users.find((candidate) => candidate.email === normalized));
      let ok = false;
      if (user?.passwordHash && user.salt) ok = await matches(password, user.salt, user.passwordHash);
      // One message for unknown email and wrong password — don't reveal which accounts exist.
      if (!user || !ok) throw new ApiError('unauthenticated', 'Incorrect email or password.');
      ctx.session.set(user.id);
      return { userId: user.id };
    },

    async signOut() {
      await ctx.sleep(0);
      ctx.session.clear();
    },

    async requestPasswordReset() {
      await ctx.gate();
      // Demo accounts live in this browser only; there is no mailbox to send a reset link to.
    },

    onAuthStateChange(listener) {
      return ctx.session.onChange(listener);
    },
  };
}
