import { computeAnalytics, type AnalyticsProfile, type AnalyticsRide } from '@/lib/analytics';
import { DOCUMENT_BUCKET, DOCUMENT_LINK_SECONDS, MAX_BULK, localDayBounds, normaliseTag, stageOf } from '@/lib/applications';
import { ApiError, errors } from '@/lib/errors';
import { sanitizeText } from '@/lib/sanitize';
import type { AdminService, AdminUserDetail, ApplicationQuery, BulkReviewResult } from '@/types/api';
import type { AdminApplicationRow, AdminRideRow, AdminUserRow, ApplicationStats, AuditEntryView, Page, ReportView, RideStatus, Role } from '@/types/domain';
import {
  RIDE_SELECT,
  assertUuid,
  fetchProfiles,
  filterText,
  rpc,
  toListings,
  unique,
  unwrap,
  unwrapPage,
  type SupabaseContext,
} from './db';
import {
  formerMember,
  toReport,
  toSummary,
  toVerification,
  type PassengerRow,
  type ProfileRow,
  type ReportRow,
  type RideRow,
  type VerificationRow,
} from './rows';

interface AnalyticsFacts {
  profiles: AnalyticsProfile[];
  rides: AnalyticsRide[];
  openReports: number;
  pendingVerifications: number;
}

/** A row of the application_queue view: the application plus the member's name, e-mail and role. */
interface QueueRow {
  user_id: string;
  application_ref: string;
  status: VerificationRow['status'];
  review_requested: boolean;
  review_started_at: string | null;
  submitted_at: string | null;
  reviewed_at: string | null;
  email_domain: string;
  student_id_ref: string | null;
  applicant_name: string | null;
  rejection_code: VerificationRow['rejection_code'];
  tags: string[];
  has_document: boolean;
  ocr_used: boolean;
  full_name: string;
  email: string;
  role: Role;
  account_status: ProfileRow['account_status'];
}

interface AuditRow {
  id: string;
  actor_id: string | null;
  action: string;
  detail: string | null;
  ip_address: string | null;
  created_at: string;
}

interface StatsPayload extends Omit<ApplicationStats, 'trend'> {
  trend: ApplicationStats['trend'] | null;
}

function page<T>(rows: T[], count: number, pageNumber: number, pageSize: number): Page<T> {
  return { items: rows, total: count, page: pageNumber, pageSize, hasMore: pageNumber * pageSize < count };
}

export function createAdminService(ctx: SupabaseContext): AdminService {
  const { client } = ctx;

  /** Join the verification record, completed-ride count and open reports onto a page of member rows. */
  async function userRows(rows: readonly ProfileRow[]): Promise<AdminUserRow[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((row) => row.id);
    const [verifications, stats, reports] = await Promise.all([
      unwrap<Array<Pick<VerificationRow, 'user_id' | 'method' | 'review_requested'>>>(
        client.from('campus_verifications').select('user_id, method, review_requested').in('user_id', ids),
      ),
      unwrap<Array<{ id: string; rides_completed: number }>>(client.from('public_profiles').select('id, rides_completed').in('id', ids)),
      unwrap<Array<{ target_user_id: string }>>(
        client.from('reports').select('target_user_id').in('target_user_id', ids).in('status', ['open', 'reviewing']),
      ),
    ]);
    return rows.map((row): AdminUserRow => {
      const verification = verifications.find((v) => v.user_id === row.id);
      return {
        id: row.id,
        fullName: row.full_name,
        email: row.email,
        phone: row.phone,
        role: row.role,
        department: row.department,
        year: row.year,
        verificationStatus: row.verification_status,
        verificationMethod: verification?.method ?? null,
        reviewRequested: verification?.review_requested ?? false,
        accountStatus: row.account_status,
        ratingAvg: Number(row.rating_avg),
        ratingCount: row.rating_count,
        ridesCompleted: stats.find((s) => s.id === row.id)?.rides_completed ?? 0,
        openReports: reports.filter((r) => r.target_user_id === row.id).length,
        memberSince: row.created_at,
        isDemo: row.is_demo,
      };
    });
  }

  async function reportViews(rows: readonly ReportRow[]): Promise<ReportView[]> {
    if (rows.length === 0) return [];
    const profiles = await fetchProfiles(ctx, rows.flatMap((row) => (row.target_user_id ? [row.reporter_id, row.target_user_id] : [row.reporter_id])));
    const rideIds = unique(rows.flatMap((row) => (row.ride_id ? [row.ride_id] : [])));
    const rides = rideIds.length ? await unwrap<RideRow[]>(client.from('rides').select('*').in('id', rideIds)) : [];
    return rows.map((row): ReportView => {
      const ride = rides.find((r) => r.id === row.ride_id);
      return {
        ...toReport(row),
        reporter: profiles.get(row.reporter_id) ?? formerMember(row.reporter_id),
        target: row.target_user_id ? (profiles.get(row.target_user_id) ?? formerMember(row.target_user_id)) : null,
        ride: ride ? toSummary(ride) : null,
      };
    });
  }

  return {
    async getAnalytics() {
      const facts = await rpc<AnalyticsFacts>(client, 'admin_analytics_facts');
      return computeAnalytics({
        now: new Date(),
        profiles: facts.profiles,
        rides: facts.rides,
        openReports: facts.openReports,
        pendingVerifications: facts.pendingVerifications,
      });
    },

    async listUsers(query) {
      let request = client.from('profiles').select('*', { count: 'exact' });
      if (query.role) request = request.eq('role', query.role);
      if (query.verification) request = request.eq('verification_status', query.verification);
      if (query.account) request = request.eq('account_status', query.account);
      const text = filterText(query.query ?? '');
      if (text) request = request.or(`full_name.ilike.%${text}%,email.ilike.%${text}%,department.ilike.%${text}%`);
      const from = (query.page - 1) * query.pageSize;
      const { rows, count } = await unwrapPage<ProfileRow>(request.order('created_at', { ascending: false }).range(from, from + query.pageSize - 1));
      return page(await userRows(rows), count, query.page, query.pageSize);
    },

    async getUserDetail(userId): Promise<AdminUserDetail> {
      assertUuid(userId, 'That member');
      const profile = await unwrap<ProfileRow | null>(client.from('profiles').select('*').eq('id', userId).maybeSingle());
      if (!profile) throw errors.notFound('That member');

      const [verification, driven, ridden, reports, [user]] = await Promise.all([
        unwrap<VerificationRow | null>(client.from('campus_verifications').select('*').eq('user_id', userId).maybeSingle()),
        unwrap<RideRow[]>(client.from('rides').select('*').eq('driver_id', userId).order('departs_at', { ascending: false }).limit(25)),
        unwrap<Array<Pick<PassengerRow, 'ride_id'> & { rides: RideRow }>>(
          client.from('ride_passengers').select('ride_id, rides!inner(*)').eq('passenger_id', userId).limit(25),
        ),
        unwrap<ReportRow[]>(
          client.from('reports').select('*').or(`target_user_id.eq.${userId},reporter_id.eq.${userId}`).order('created_at', { ascending: false }).limit(50),
        ),
        userRows([profile]),
      ]);

      const rides = [
        ...driven.map((ride) => ({ ride, role: 'driver' as const })),
        ...ridden.map((row) => ({ ride: row.rides, role: 'passenger' as const })),
      ]
        .sort((a, b) => b.ride.departs_at.localeCompare(a.ride.departs_at))
        .slice(0, 25)
        .map(({ ride, role }) => ({
          rideId: ride.id,
          role,
          originName: ride.origin_name,
          destinationName: ride.destination_name,
          departAt: ride.departs_at,
          status: ride.status as RideStatus,
        }));

      return {
        user: user!,
        verification: verification ? toVerification(verification) : null,
        rides,
        reports: await reportViews(reports),
      };
    },

    async listApplications(query: ApplicationQuery): Promise<Page<AdminApplicationRow>> {
      let request = client.from('application_queue').select('*', { count: 'exact' });

      if (query.stage === 'submitted' || query.stage === 'under_review') {
        request = request.eq('status', 'pending').eq('review_requested', true);
        request = query.stage === 'submitted' ? request.is('review_started_at', null) : request.not('review_started_at', 'is', null);
      } else if (query.stage === 'action_required') {
        request = request.eq('status', 'rejected');
      } else if (query.stage === 'approved') {
        request = request.eq('status', 'verified');
      }

      const from = query.from ? localDayBounds(query.from) : null;
      const to = query.to ? localDayBounds(query.to) : null;
      if (from) request = request.gte('submitted_at', from.start);
      if (to) request = request.lte('submitted_at', to.end);
      if (query.domain) request = request.eq('email_domain', query.domain.trim().toLowerCase());
      if (query.role) request = request.eq('role', query.role);
      if (query.tag) {
        const tag = normaliseTag(query.tag);
        if (!tag) return page([], 0, query.page, query.pageSize);
        request = request.contains('tags', [tag]);
      }
      const text = filterText(query.query ?? '');
      if (text) {
        request = request.or(
          [`application_ref.ilike.%${text}%`, `student_id_ref.ilike.%${text}%`, `applicant_name.ilike.%${text}%`, `full_name.ilike.%${text}%`, `email.ilike.%${text}%`].join(','),
        );
      }

      const offset = (query.page - 1) * query.pageSize;
      const { rows, count } = await unwrapPage<QueueRow>(
        request.order('submitted_at', { ascending: false, nullsFirst: false }).range(offset, offset + query.pageSize - 1),
      );
      const items = rows.map((row): AdminApplicationRow => ({
        userId: row.user_id,
        applicationRef: row.application_ref,
        fullName: row.applicant_name ?? row.full_name,
        email: row.email,
        role: row.role,
        emailDomain: row.email_domain,
        studentIdRef: row.student_id_ref,
        stage: stageOf({ status: row.status, reviewRequested: row.review_requested, reviewStartedAt: row.review_started_at, applicationRef: row.application_ref }) ?? 'submitted',
        submittedAt: row.submitted_at,
        reviewedAt: row.reviewed_at,
        tags: row.tags ?? [],
        rejectionCode: row.rejection_code,
        hasDocument: row.has_document,
        ocrUsed: row.ocr_used,
        accountStatus: row.account_status,
      }));
      return page(items, count, query.page, query.pageSize);
    },

    async startReview(userId) {
      assertUuid(userId, 'That application');
      return toVerification(await rpc<VerificationRow>(client, 'admin_start_review', { p_user_id: userId }));
    },

    async reviewApplication(userId, input) {
      assertUuid(userId, 'That application');
      const note = input.note ? sanitizeText(input.note, 300) : null;
      if (input.decision === 'reject') {
        if (!input.reasonCode) throw errors.validation('Choose a reason so the member knows what to fix.');
        if (input.reasonCode === 'other' && !note) throw errors.validation('Add a short reason so the member knows what to fix.');
      }
      return toVerification(
        await rpc<VerificationRow>(client, 'admin_review_application', {
          p_user_id: userId,
          p_decision: input.decision,
          p_reason_code: input.decision === 'reject' ? (input.reasonCode ?? null) : null,
          p_note: note,
        }),
      );
    },

    async bulkReview(userIds, input): Promise<BulkReviewResult> {
      const ids = unique(userIds);
      if (ids.length === 0) throw errors.validation('Select at least one application.');
      if (ids.length > MAX_BULK) throw errors.validation(`Select up to ${MAX_BULK} applications at a time.`);
      ids.forEach((id) => assertUuid(id, 'That application'));
      const note = input.note ? sanitizeText(input.note, 300) : null;
      if (input.decision === 'reject') {
        if (!input.reasonCode) throw errors.validation('Choose a reason so the members know what to fix.');
        if (input.reasonCode === 'other' && !note) throw errors.validation('Add a short reason so the members know what to fix.');
      }
      return rpc<BulkReviewResult>(client, 'admin_bulk_review', {
        p_user_ids: ids,
        p_decision: input.decision,
        p_reason_code: input.decision === 'reject' ? (input.reasonCode ?? null) : null,
        p_note: note,
      });
    },

    async tagApplications(userIds, tag, remove = false) {
      const normalised = normaliseTag(tag);
      if (!normalised) throw errors.validation('Tags are 2–24 characters: letters, numbers, spaces, - and _.');
      const ids = unique(userIds);
      if (ids.length === 0 || ids.length > MAX_BULK) throw errors.validation(`Select between 1 and ${MAX_BULK} applications.`);
      ids.forEach((id) => assertUuid(id, 'That application'));
      return rpc<number>(client, 'admin_tag_applications', { p_user_ids: ids, p_tag: normalised, p_remove: remove });
    },

    async getApplicationDocument(userId) {
      assertUuid(userId, 'That application');
      const row = await unwrap<{ document_path: string | null } | null>(
        client.from('campus_verifications').select('document_path').eq('user_id', userId).maybeSingle(),
      );
      if (!row?.document_path) return null;
      const { data, error } = await client.storage.from(DOCUMENT_BUCKET).createSignedUrl(row.document_path, DOCUMENT_LINK_SECONDS);
      if (error || !data) throw new ApiError('unknown', 'The document could not be opened. Try again in a moment.');
      return { url: data.signedUrl, expiresAt: new Date(Date.now() + DOCUMENT_LINK_SECONDS * 1000).toISOString() };
    },

    async getApplicationAudit(userId): Promise<AuditEntryView[]> {
      assertUuid(userId, 'That application');
      const rows = await unwrap<AuditRow[]>(
        client
          .from('audit_log')
          .select('id, actor_id, action, detail, ip_address, created_at')
          .eq('target_id', userId)
          .like('action', 'verification.%')
          .order('created_at', { ascending: false })
          .limit(50),
      );
      const actorIds = unique(rows.flatMap((row) => (row.actor_id ? [row.actor_id] : [])));
      const names = new Map<string, string>();
      if (actorIds.length) {
        const actors = await unwrap<Array<{ id: string; full_name: string }>>(client.from('profiles').select('id, full_name').in('id', actorIds));
        for (const actor of actors) names.set(actor.id, actor.full_name);
      }
      return rows.map((row) => ({
        id: row.id,
        action: row.action,
        actorId: row.actor_id,
        actorName: row.actor_id ? (names.get(row.actor_id) ?? 'Former member') : 'System',
        detail: row.detail,
        ipAddress: row.ip_address,
        createdAt: row.created_at,
      }));
    },

    async getApplicationStats(): Promise<ApplicationStats> {
      const stats = await rpc<StatsPayload>(client, 'admin_application_stats');
      return { ...stats, trend: stats.trend ?? [] };
    },

    async setVerification(userId, status, reason) {
      const note = reason ? sanitizeText(reason, 300) : null;
      if (status === 'rejected' && !note) throw errors.validation('Add a short reason so the member knows what to fix.');
      await rpc(client, 'admin_set_verification', { p_user_id: userId, p_status: status, p_reason: note });
    },

    async setAccountStatus(userId, status, reason) {
      await rpc(client, 'admin_set_account_status', {
        p_user_id: userId,
        p_status: status,
        p_reason: reason ? sanitizeText(reason, 300) : null,
      });
    },

    async listRides(params): Promise<Page<AdminRideRow>> {
      let request = client.from('rides').select(RIDE_SELECT, { count: 'exact' });
      if (params.status) request = request.eq('status', params.status);
      const text = filterText(params.query ?? '');
      if (text) {
        const drivers = await unwrap<Array<{ id: string }>>(client.from('profiles').select('id').ilike('full_name', `%${text}%`).limit(50));
        const clauses = [`origin_name.ilike.%${text}%`, `destination_name.ilike.%${text}%`];
        if (drivers.length) clauses.push(`driver_id.in.(${drivers.map((d) => d.id).join(',')})`);
        request = request.or(clauses.join(','));
      }
      const from = (params.page - 1) * params.pageSize;
      const { rows, count } = await unwrapPage<RideRow>(request.order('departs_at', { ascending: false }).range(from, from + params.pageSize - 1));
      if (rows.length === 0) return page([], count, params.page, params.pageSize);

      const ids = rows.map((row) => row.id);
      const [listings, seats, pending] = await Promise.all([
        toListings(ctx, rows),
        unwrap<Array<{ ride_id: string }>>(client.from('ride_passengers').select('ride_id').in('ride_id', ids).in('status', ['confirmed', 'boarded', 'dropped_off'])),
        unwrap<Array<{ ride_id: string }>>(client.from('ride_requests').select('ride_id').in('ride_id', ids).eq('status', 'pending')),
      ]);
      const items = listings.map((ride): AdminRideRow => ({
        ride,
        passengerCount: seats.filter((s) => s.ride_id === ride.id).length,
        pendingRequests: pending.filter((p) => p.ride_id === ride.id).length,
      }));
      return page(items, count, params.page, params.pageSize);
    },

    async listReports(params): Promise<Page<ReportView>> {
      let request = client.from('reports').select('*', { count: 'exact' });
      if (params.status === 'active') request = request.in('status', ['open', 'reviewing']);
      else if (params.status) request = request.eq('status', params.status);
      const from = (params.page - 1) * params.pageSize;
      // status_rank is a generated column: open → reviewing → resolved → dismissed.
      const { rows, count } = await unwrapPage<ReportRow>(
        request.order('status_rank', { ascending: true }).order('created_at', { ascending: false }).range(from, from + params.pageSize - 1),
      );
      return page(await reportViews(rows), count, params.page, params.pageSize);
    },

    async resolveReport(reportId, input) {
      const note = input.note ? sanitizeText(input.note, 500) : null;
      if ((input.status === 'resolved' || input.status === 'dismissed') && !note) {
        throw errors.validation('Add a resolution note — it is kept in the audit trail.');
      }
      const row = await rpc<ReportRow>(client, 'admin_resolve_report', { p_report_id: reportId, p_status: input.status, p_note: note });
      return toReport(row);
    },
  };
}
