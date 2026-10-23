import { errors } from '@/lib/errors';
import { computeAnalytics, type AnalyticsRide } from '@/lib/analytics';
import { DOCUMENT_LINK_SECONDS, MAX_BULK, MAX_TAGS, localDayBounds, normaliseTag, rejectionMessage, stageOf } from '@/lib/applications';
import { can, type Permission } from '@/lib/permissions';
import { sanitizeText } from '@/lib/sanitize';
import { formatTime } from '@/lib/time';
import type { AdminService, AdminUserDetail, BulkReviewResult, ReviewInput } from '@/types/api';
import type { AdminApplicationRow, AdminUserRow, ApplicationStats, CampusVerification, Page, ReportView } from '@/types/domain';
import { appendAudit, cancelRideRecord, firstNameOf, pushNotification, seatsHeld } from './actions';
import { forbid, type Emit, type LocalContext } from './context';
import type { DbShape, ProfileRecord, VerificationRecord } from './db';
import type { Views } from './views';

function withoutSecrets(record: VerificationRecord): CampusVerification {
  const { code: _code, codeExpiresAt: _expires, ...rest } = record;
  return rest;
}

function paginate<T>(all: T[], page: number, pageSize: number): Page<T> {
  return {
    items: all.slice((page - 1) * pageSize, page * pageSize),
    total: all.length,
    page,
    pageSize,
    hasMore: page * pageSize < all.length,
  };
}

function userRow(d: DbShape, v: Views, profile: ProfileRecord): AdminUserRow {
  const verification = d.verifications.find((record) => record.userId === profile.id) ?? null;
  return {
    id: profile.id,
    fullName: profile.fullName,
    email: profile.email,
    phone: profile.phone,
    role: profile.role,
    department: profile.department,
    year: profile.year,
    verificationStatus: profile.verificationStatus,
    verificationMethod: verification?.method ?? null,
    reviewRequested: verification?.reviewRequested ?? false,
    accountStatus: profile.accountStatus,
    ratingAvg: profile.ratingAvg,
    ratingCount: profile.ratingCount,
    ridesCompleted: v.stats(profile.id).ridesCompleted,
    openReports: d.reports.filter((r) => r.targetUserId === profile.id && ['open', 'reviewing'].includes(r.status)).length,
    memberSince: profile.memberSince,
    isDemo: profile.isDemo,
  };
}

/** One review decision, shared by the single and bulk entry points. Mirrors _review_application in the database. */
function decide(d: DbShape, emit: Emit, now: Date, adminId: string, userId: string, input: ReviewInput): VerificationRecord {
  const profile = d.profiles.find((p) => p.id === userId);
  const record = d.verifications.find((r) => r.userId === userId);
  if (!profile || !record) throw errors.notFound('That application');
  const note = input.note ? sanitizeText(input.note, 300) : null;
  const stamp = now.toISOString();
  const data = record.applicationRef ? { applicationRef: record.applicationRef } : {};

  if (input.decision === 'approve') {
    profile.verificationStatus = 'verified';
    record.status = 'verified';
    record.reviewedAt = stamp;
    record.reviewRequested = false;
    record.rejectionReason = null;
    record.rejectionCode = null;
    appendAudit(d, now, adminId, 'verification.approved', userId, note);
    pushNotification(d, emit, now, { userId, type: 'verification_update', title: 'Campus account verified', body: 'You can now find rides, offer rides and message drivers.', data });
  } else if (input.decision === 'reject') {
    if (!input.reasonCode) throw errors.validation('Choose a reason so the member knows what to fix.');
    if (input.reasonCode === 'other' && !note) throw errors.validation('Add a short reason so the member knows what to fix.');
    const message = rejectionMessage(input.reasonCode, note);
    profile.verificationStatus = 'rejected';
    record.status = 'rejected';
    record.reviewedAt = stamp;
    record.reviewRequested = false;
    record.rejectionReason = message;
    record.rejectionCode = input.reasonCode;
    appendAudit(d, now, adminId, 'verification.rejected', userId, `${input.reasonCode}${note ? `: ${note}` : ''}`);
    pushNotification(d, emit, now, {
      userId,
      type: 'verification_update',
      title: 'Action required on your application',
      body: `${message} You can upload a new document without re-entering your details.`,
      data: { ...data, reasonCode: input.reasonCode, reupload: true },
    });
  } else {
    profile.verificationStatus = 'pending';
    record.status = 'pending';
    record.reviewedAt = stamp;
    record.reviewStartedAt = null;
    record.rejectionReason = null;
    record.rejectionCode = null;
    appendAudit(d, now, adminId, 'verification.reset', userId, note);
    pushNotification(d, emit, now, { userId, type: 'verification_update', title: 'Verification reset', body: 'Your verification is pending review again.', data });
  }
  record.updatedAt = stamp;
  return record;
}

export function createAdminService(ctx: LocalContext): AdminService {
  /** Server-side authorisation: every admin call re-checks the role regardless of what the UI showed. */
  const assertAdmin = (actor: Parameters<typeof can>[0], permission: Permission) => {
    const decision = can(actor, permission);
    if (!decision.allowed) throw forbid(decision);
  };

  return {
    async getAnalytics() {
      await ctx.gate();
      return ctx.query(({ d, actor }) => {
        assertAdmin(actor, 'admin.access');
        const rides: AnalyticsRide[] = d.rides.map((ride) => {
          const riders = d.passengers.filter(
            (p) => p.rideId === ride.id && ['confirmed', 'boarded', 'dropped_off'].includes(p.status),
          );
          return {
            status: ride.status,
            departAt: ride.departAt,
            originName: ride.stops[0]!.name,
            destinationName: ride.stops[ride.stops.length - 1]!.name,
            originLat: ride.stops[0]!.lat,
            originLng: ride.stops[0]!.lng,
            distanceKm: ride.distanceKm,
            vehicleType: ride.vehicleType,
            seatsShared: riders.reduce((sum, p) => sum + p.seats, 0),
          };
        });
        return computeAnalytics({
          now: ctx.now(),
          profiles: d.profiles.map((p) => ({
            createdAt: p.memberSince,
            verificationStatus: p.verificationStatus,
            accountStatus: p.accountStatus,
            ratingAvg: p.ratingAvg,
            ratingCount: p.ratingCount,
          })),
          rides,
          openReports: d.reports.filter((r) => ['open', 'reviewing'].includes(r.status)).length,
          pendingVerifications: d.verifications.filter((r) => r.status === 'pending' && r.reviewRequested).length,
        });
      });
    },

    async listUsers(query) {
      await ctx.gate();
      return ctx.query(({ d, v, actor }) => {
        assertAdmin(actor, 'admin.users.manage');
        const text = query.query?.trim().toLowerCase();
        const rows = d.profiles
          .filter((p) => !query.role || p.role === query.role)
          .filter((p) => !query.verification || p.verificationStatus === query.verification)
          .filter((p) => !query.account || p.accountStatus === query.account)
          .filter(
            (p) =>
              !text ||
              p.fullName.toLowerCase().includes(text) ||
              p.email.toLowerCase().includes(text) ||
              (p.department ?? '').toLowerCase().includes(text),
          )
          .sort((a, b) => b.memberSince.localeCompare(a.memberSince))
          .map((p) => userRow(d, v, p));
        return paginate(rows, query.page, query.pageSize);
      });
    },

    async getUserDetail(userId): Promise<AdminUserDetail> {
      await ctx.gate();
      return ctx.query(({ d, v, actor }) => {
        assertAdmin(actor, 'admin.users.manage');
        const profile = v.profileRecord(userId);
        const rides = d.rides
          .map((ride) => {
            if (ride.driverId === userId) return { ride, role: 'driver' as const };
            const rode = d.passengers.some((p) => p.rideId === ride.id && p.passengerId === userId);
            return rode ? { ride, role: 'passenger' as const } : null;
          })
          .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
          .sort((a, b) => b.ride.departAt.localeCompare(a.ride.departAt))
          .slice(0, 25)
          .map(({ ride, role }) => ({
            rideId: ride.id,
            role,
            originName: ride.stops[0]!.name,
            destinationName: ride.stops[ride.stops.length - 1]!.name,
            departAt: ride.departAt,
            status: ride.status,
          }));
        const verification = d.verifications.find((r) => r.userId === userId) ?? null;
        const reports = d.reports
          .filter((r) => r.targetUserId === userId || r.reporterId === userId)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((r) => reportView(d, v, r));
        return {
          user: userRow(d, v, profile),
          verification: verification ? withoutSecrets(verification) : null,
          rides,
          reports,
        };
      });
    },

    async listApplications(query): Promise<Page<AdminApplicationRow>> {
      await ctx.gate();
      return ctx.query(({ d, actor }) => {
        assertAdmin(actor, 'admin.users.manage');
        const text = query.query?.trim().toLowerCase();
        const from = query.from ? localDayBounds(query.from) : null;
        const to = query.to ? localDayBounds(query.to) : null;
        const tag = query.tag ? normaliseTag(query.tag) : null;
        const rows = d.verifications
          .flatMap((record) => {
            const profile = d.profiles.find((p) => p.id === record.userId);
            return record.applicationRef && profile ? [{ record, profile }] : [];
          })
          .filter(({ record }) => !query.stage || stageOf(record) === query.stage)
          .filter(({ record }) => !from || (record.submittedAt !== null && record.submittedAt >= from.start))
          .filter(({ record }) => !to || (record.submittedAt !== null && record.submittedAt <= to.end))
          .filter(({ record }) => !query.domain || record.emailDomain === query.domain.trim().toLowerCase())
          .filter(({ profile }) => !query.role || profile.role === query.role)
          .filter(({ record }) => !query.tag || (tag !== null && record.tags.includes(tag)))
          .filter(
            ({ record, profile }) =>
              !text ||
              (record.applicationRef ?? '').toLowerCase().includes(text) ||
              (record.studentIdRef ?? '').toLowerCase().includes(text) ||
              (record.applicantName ?? '').toLowerCase().includes(text) ||
              profile.fullName.toLowerCase().includes(text) ||
              profile.email.toLowerCase().includes(text),
          )
          .sort((a, b) => (b.record.submittedAt ?? '').localeCompare(a.record.submittedAt ?? ''))
          .map(
            ({ record, profile }): AdminApplicationRow => ({
              userId: record.userId,
              applicationRef: record.applicationRef ?? '',
              fullName: record.applicantName ?? profile.fullName,
              email: profile.email,
              role: profile.role,
              emailDomain: record.emailDomain,
              studentIdRef: record.studentIdRef,
              stage: stageOf(record) ?? 'submitted',
              submittedAt: record.submittedAt,
              reviewedAt: record.reviewedAt,
              tags: [...record.tags],
              rejectionCode: record.rejectionCode,
              hasDocument: record.hasDocument,
              ocrUsed: record.ocrUsed,
              accountStatus: profile.accountStatus,
            }),
          );
        return paginate(rows, query.page, query.pageSize);
      });
    },

    async startReview(userId) {
      await ctx.gate();
      return ctx.mutate(({ d, me, actor, emit, now }) => {
        assertAdmin(actor, 'admin.users.manage');
        const record = d.verifications.find((r) => r.userId === userId);
        if (!record || !me) throw errors.notFound('That application');
        // Idempotent: opening an application that is already under review (or decided) changes nothing.
        if (record.status === 'pending' && record.reviewRequested && !record.reviewStartedAt) {
          record.reviewStartedAt = now.toISOString();
          record.updatedAt = record.reviewStartedAt;
          appendAudit(d, now, me.id, 'verification.review_started', userId, record.applicationRef);
          pushNotification(d, emit, now, {
            userId,
            type: 'verification_update',
            title: 'Your application is under review',
            body: `An administrator has started reviewing ${record.applicationRef ?? 'your application'}.`,
            data: record.applicationRef ? { applicationRef: record.applicationRef } : {},
          });
        }
        return withoutSecrets(record);
      });
    },

    async reviewApplication(userId, input) {
      await ctx.gate();
      return ctx.mutate(({ d, me, actor, emit, now }) => {
        assertAdmin(actor, 'admin.users.manage');
        if (!me) throw errors.unauthenticated();
        return withoutSecrets(decide(d, emit, now, me.id, userId, input));
      });
    },

    async bulkReview(userIds, input): Promise<BulkReviewResult> {
      await ctx.gate();
      const ids = [...new Set(userIds)];
      if (ids.length === 0) throw errors.validation('Select at least one application.');
      if (ids.length > MAX_BULK) throw errors.validation(`Select up to ${MAX_BULK} applications at a time.`);
      const note = input.note ? sanitizeText(input.note, 300) : null;
      if (input.decision === 'reject') {
        if (!input.reasonCode) throw errors.validation('Choose a reason so the members know what to fix.');
        if (input.reasonCode === 'other' && !note) throw errors.validation('Add a short reason so the members know what to fix.');
      }
      return ctx.mutate(({ d, me, actor, emit, now }) => {
        assertAdmin(actor, 'admin.users.manage');
        if (!me) throw errors.unauthenticated();
        const failed: BulkReviewResult['failed'] = [];
        let processed = 0;
        for (const userId of ids) {
          try {
            decide(d, emit, now, me.id, userId, input);
            processed += 1;
          } catch (error) {
            failed.push({ userId, message: error instanceof Error ? error.message : 'Could not process this application.' });
          }
        }
        return { processed, failed };
      });
    },

    async tagApplications(userIds, tag, remove = false) {
      await ctx.gate();
      const normalised = normaliseTag(tag);
      if (!normalised) throw errors.validation('Tags are 2–24 characters: letters, numbers, spaces, - and _.');
      const ids = [...new Set(userIds)];
      if (ids.length === 0 || ids.length > MAX_BULK) throw errors.validation(`Select between 1 and ${MAX_BULK} applications.`);
      return ctx.mutate(({ d, me, actor, now }) => {
        assertAdmin(actor, 'admin.users.manage');
        if (!me) throw errors.unauthenticated();
        let changed = 0;
        for (const userId of ids) {
          const record = d.verifications.find((r) => r.userId === userId);
          if (!record) continue;
          if (remove) {
            if (!record.tags.includes(normalised)) continue;
            record.tags = record.tags.filter((t) => t !== normalised);
          } else {
            if (record.tags.includes(normalised) || record.tags.length >= MAX_TAGS) continue;
            record.tags = [...record.tags, normalised];
          }
          appendAudit(d, now, me.id, remove ? 'verification.untagged' : 'verification.tagged', userId, normalised);
          changed += 1;
        }
        return changed;
      });
    },

    async getApplicationDocument(userId) {
      await ctx.gate();
      return ctx.query(({ d, actor }) => {
        assertAdmin(actor, 'admin.users.manage');
        const record = d.verifications.find((r) => r.userId === userId);
        if (!record?.hasDocument) return null;
        // The offline backend keeps no files: show a clearly labelled stand-in instead.
        const svg =
          '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400"><rect width="640" height="400" rx="18" fill="#eef2f7"/>' +
          '<rect x="36" y="44" width="150" height="190" rx="10" fill="#cfd8e3"/><rect x="214" y="60" width="300" height="20" rx="6" fill="#cfd8e3"/>' +
          '<rect x="214" y="104" width="220" height="16" rx="6" fill="#dbe3ec"/><rect x="214" y="140" width="260" height="16" rx="6" fill="#dbe3ec"/>' +
          '<text x="320" y="330" font-family="sans-serif" font-size="18" text-anchor="middle" fill="#5b6b80">Placeholder — the offline backend does not store documents</text></svg>';
        return { url: `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`, expiresAt: new Date(ctx.now().getTime() + DOCUMENT_LINK_SECONDS * 1000).toISOString() };
      });
    },

    async getApplicationAudit(userId) {
      await ctx.gate();
      return ctx.query(({ d, v, actor }) => {
        assertAdmin(actor, 'admin.users.manage');
        return d.audit
          .filter((entry) => entry.targetId === userId && entry.action.startsWith('verification.'))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .slice(0, 50)
          .map((entry) => ({
            id: entry.id,
            action: entry.action,
            actorId: entry.actorId,
            actorName: v.profileMap.get(entry.actorId)?.fullName ?? 'Former member',
            detail: entry.detail,
            ipAddress: null,
            createdAt: entry.createdAt,
          }));
      });
    },

    async getApplicationStats(): Promise<ApplicationStats> {
      await ctx.gate();
      return ctx.query(({ d, actor }) => {
        assertAdmin(actor, 'admin.users.manage');
        const applications = d.verifications.filter((r) => r.applicationRef);
        const approved = applications.filter((r) => r.status === 'verified');
        const rejected = applications.filter((r) => r.status === 'rejected');
        const pending = applications.filter((r) => r.status === 'pending' && r.reviewRequested);
        const hours = approved
          .filter((r) => r.submittedAt && r.reviewedAt && r.reviewedAt >= r.submittedAt)
          .map((r) => (new Date(r.reviewedAt!).getTime() - new Date(r.submittedAt!).getTime()) / 3_600_000);
        const today = new Date(ctx.now());
        today.setHours(0, 0, 0, 0);
        const trend = Array.from({ length: 30 }, (_, i) => {
          const start = new Date(today);
          start.setDate(today.getDate() - (29 - i));
          const end = new Date(start);
          end.setDate(start.getDate() + 1);
          const within = (action: string[]) =>
            d.audit.filter((entry) => action.includes(entry.action) && entry.createdAt >= start.toISOString() && entry.createdAt < end.toISOString()).length;
          const label = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;
          return { date: label, submitted: within(['verification.submitted', 'verification.reuploaded']), approved: within(['verification.approved']) };
        });
        return {
          total: applications.length,
          pending: pending.length,
          underReview: pending.filter((r) => r.reviewStartedAt).length,
          approved: approved.length,
          rejected: rejected.length,
          approvalRate: approved.length + rejected.length === 0 ? null : Math.round((1000 * approved.length) / (approved.length + rejected.length)) / 10,
          avgProcessingHours: hours.length === 0 ? null : Math.round((10 * hours.reduce((a, b) => a + b, 0)) / hours.length) / 10,
          trend,
        };
      });
    },

    async setVerification(userId, status, reason) {
      await ctx.gate();
      ctx.mutate(({ d, me, actor, emit, now }) => {
        assertAdmin(actor, 'admin.users.manage');
        const profile = d.profiles.find((p) => p.id === userId);
        const record = d.verifications.find((r) => r.userId === userId);
        if (!profile || !record || !me) throw errors.notFound('That member');
        const note = reason ? sanitizeText(reason, 300) : null;
        if (status === 'rejected' && !note) throw errors.validation('Add a short reason so the member knows what to fix.');
        profile.verificationStatus = status;
        record.status = status;
        record.reviewedAt = now.toISOString();
        record.updatedAt = record.reviewedAt;
        record.reviewRequested = status === 'pending' ? record.reviewRequested : false;
        record.rejectionReason = status === 'rejected' ? note : null;
        appendAudit(d, now, me.id, `verification.${status}`, userId, note);
        pushNotification(d, emit, now, {
          userId,
          type: 'verification_update',
          title: status === 'verified' ? 'Campus account verified' : status === 'rejected' ? 'Verification needs attention' : 'Verification reset',
          body:
            status === 'verified'
              ? 'You can now find rides, offer rides and message drivers.'
              : status === 'rejected'
                ? `Your verification was not approved. ${note ?? ''}`.trim()
                : 'Your verification is pending review again.',
        });
      });
    },

    async setAccountStatus(userId, status, reason) {
      await ctx.gate();
      ctx.mutate(({ d, me, actor, emit, now }) => {
        assertAdmin(actor, 'admin.users.manage');
        const profile = d.profiles.find((p) => p.id === userId);
        if (!profile || !me) throw errors.notFound('That member');
        if (profile.id === me.id) throw errors.validation('You cannot suspend your own account.');
        if (profile.role === 'admin') throw errors.validation('Administrators cannot be suspended from here.');
        const note = reason ? sanitizeText(reason, 300) : null;
        profile.accountStatus = status;
        appendAudit(d, now, me.id, `account.${status}`, userId, note);
        if (status !== 'suspended') return;

        for (const ride of d.rides.filter((r) => r.driverId === userId && r.status === 'scheduled')) {
          cancelRideRecord(d, emit, now, ride, 'The driver’s account is no longer active', false);
        }
        for (const request of d.requests.filter((r) => r.passengerId === userId && r.status === 'pending')) {
          request.status = 'cancelled';
          request.updatedAt = now.toISOString();
        }
        for (const passenger of d.passengers.filter((p) => p.passengerId === userId && p.status === 'confirmed')) {
          const ride = d.rides.find((r) => r.id === passenger.rideId);
          if (!ride || ride.status !== 'scheduled') continue;
          passenger.status = 'cancelled';
          ride.seatsTaken = seatsHeld(d, ride.id);
          pushNotification(d, emit, now, {
            userId: ride.driverId,
            type: 'ride_cancelled',
            title: 'A passenger is no longer available',
            body: `${firstNameOf(d, userId)} can no longer join your ${formatTime(ride.departAt)} ride.`,
            data: { rideId: ride.id },
          });
        }
        emit({ type: 'rides' });
      });
    },

    async listRides(params) {
      await ctx.gate();
      return ctx.query(({ d, v, actor }) => {
        assertAdmin(actor, 'admin.access');
        const text = params.query?.trim().toLowerCase();
        const rows = d.rides
          .filter((ride) => !params.status || ride.status === params.status)
          .filter((ride) => {
            if (!text) return true;
            const driver = v.profileMap.get(ride.driverId);
            return (
              ride.stops.some((s) => s.name.toLowerCase().includes(text)) ||
              (driver?.fullName.toLowerCase().includes(text) ?? false)
            );
          })
          .sort((a, b) => b.departAt.localeCompare(a.departAt))
          .map((ride) => ({
            ride: v.listing(ride),
            passengerCount: v.confirmedPassengers(ride.id).length,
            pendingRequests: d.requests.filter((r) => r.rideId === ride.id && r.status === 'pending').length,
          }));
        return paginate(rows, params.page, params.pageSize);
      });
    },

    async listReports(params) {
      await ctx.gate();
      return ctx.query(({ d, v, actor }) => {
        assertAdmin(actor, 'admin.reports.manage');
        const order = { open: 0, reviewing: 1, resolved: 2, dismissed: 3 } as const;
        const rows = d.reports
          .filter((r) => {
            if (!params.status) return true;
            if (params.status === 'active') return r.status === 'open' || r.status === 'reviewing';
            return r.status === params.status;
          })
          .sort((a, b) => order[a.status] - order[b.status] || b.createdAt.localeCompare(a.createdAt))
          .map((r) => reportView(d, v, r));
        return paginate(rows, params.page, params.pageSize);
      });
    },

    async resolveReport(reportId, input) {
      await ctx.gate();
      return ctx.mutate(({ d, me, actor, emit, now }) => {
        assertAdmin(actor, 'admin.reports.manage');
        const report = d.reports.find((r) => r.id === reportId);
        if (!report || !me) throw errors.notFound('That report');
        const note = input.note ? sanitizeText(input.note, 500) : null;
        if ((input.status === 'resolved' || input.status === 'dismissed') && !note) {
          throw errors.validation('Add a resolution note — it is kept in the audit trail.');
        }
        report.status = input.status;
        report.resolutionNote = note ?? report.resolutionNote;
        report.updatedAt = now.toISOString();
        if (input.status === 'resolved' || input.status === 'dismissed') {
          report.resolvedBy = me.id;
          report.resolvedAt = now.toISOString();
        }
        appendAudit(d, now, me.id, `report.${input.status}`, report.id, note);
        pushNotification(d, emit, now, {
          userId: report.reporterId,
          type: 'report_update',
          title: input.status === 'reviewing' ? 'We are looking into your report' : 'Your report was reviewed',
          body:
            input.status === 'reviewing'
              ? 'A campus administrator has picked up your report.'
              : 'Thank you for helping keep SmartRide safe. A resolution note has been recorded.',
          data: { reportId: report.id },
        });
        return report;
      });
    },
  };
}

function reportView(d: DbShape, v: Views, report: DbShape['reports'][number]): ReportView {
  const ride = report.rideId ? d.rides.find((r) => r.id === report.rideId) : undefined;
  return {
    ...report,
    reporter: v.publicProfile(report.reporterId),
    target: report.targetUserId ? v.publicProfile(report.targetUserId) : null,
    ride: ride ? v.summary(ride) : null,
  };
}

