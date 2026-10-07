import { errors } from '@/lib/errors';
import { computeAnalytics, type AnalyticsRide } from '@/lib/analytics';
import { can, type Permission } from '@/lib/permissions';
import { sanitizeText } from '@/lib/sanitize';
import { formatTime } from '@/lib/time';
import type { AdminService, AdminUserDetail } from '@/types/api';
import type { AdminUserRow, CampusVerification, Page, ReportView } from '@/types/domain';
import { appendAudit, cancelRideRecord, firstNameOf, pushNotification, seatsHeld } from './actions';
import { forbid, type LocalContext } from './context';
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

