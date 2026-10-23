import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { createRateLimiter } from '@/lib/rateLimit';
import { createAdminService } from './admin';
import { createVerificationService } from './accounts';
import type { SupabaseContext } from './db';
import type { VerificationRow } from './rows';

const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '33333333-3333-4333-8333-333333333333';

type Reply = { data?: unknown; error?: { code?: string; message: string } | null; count?: number };

interface Call {
  table?: string;
  method: string;
  args: unknown[];
}

const verificationRow = (overrides: Partial<VerificationRow> = {}): VerificationRow => ({
  id: '44444444-4444-4444-8444-444444444444',
  user_id: ME,
  method: 'manual_review',
  status: 'pending',
  email_domain: 'example.com',
  is_campus_email: false,
  review_requested: true,
  student_id_ref: '22071A0599',
  note: null,
  rejection_reason: null,
  reviewed_at: null,
  created_at: '2026-10-23T08:00:00Z',
  updated_at: '2026-10-23T08:00:00Z',
  application_ref: 'SR-ABCD2345',
  submitted_at: '2026-10-23T08:00:00Z',
  review_started_at: null,
  applicant_name: 'Fatima Sheikh',
  applicant_dob: null,
  document_path: `${ME}/photo.jpg`,
  ocr_used: false,
  rejection_code: null,
  tags: [],
  ...overrides,
});

/**
 * A client that records every call. `rpc` answers from `rpcReply`; table queries are chainable and resolve to `tableReply`;
 * the storage bucket answers from `storage`.
 */
function fakeContext(
  options: {
    rpcReply?: Reply | ((fn: string, args: Record<string, unknown>) => Reply);
    tableReply?: Reply | ((table: string) => Reply);
    storage?: { uploadError?: boolean; signedUrl?: string | null };
  } = {},
) {
  const calls: Call[] = [];
  const uploads: Array<{ path: string; contentType?: string }> = [];
  const removed: string[][] = [];
  const signed: Array<{ path: string; seconds: number }> = [];

  const rpc = vi.fn(async (fn: string, args: Record<string, unknown> = {}) => {
    calls.push({ method: `rpc:${fn}`, args: [args] });
    const answer = typeof options.rpcReply === 'function' ? options.rpcReply(fn, args) : (options.rpcReply ?? { data: null });
    return { data: answer.data ?? null, error: answer.error ?? null };
  });

  const from = (table: string) => {
    const builder: Record<string, unknown> = {};
    for (const method of ['select', 'eq', 'is', 'not', 'gte', 'lte', 'contains', 'or', 'order', 'range', 'like', 'in', 'limit', 'maybeSingle']) {
      builder[method] = (...args: unknown[]) => {
        calls.push({ table, method, args });
        return builder;
      };
    }
    builder.then = (resolve: (value: unknown) => unknown) => {
      const answer = typeof options.tableReply === 'function' ? options.tableReply(table) : (options.tableReply ?? { data: [] });
      return Promise.resolve({ data: answer.data ?? null, error: answer.error ?? null, count: answer.count }).then(resolve);
    };
    return builder;
  };

  const client = {
    rpc,
    from,
    auth: { getSession: async () => ({ data: { session: { user: { id: ME } } }, error: null }) },
    storage: {
      from: (bucket: string) => {
        calls.push({ method: 'storage.from', args: [bucket] });
        return {
          upload: async (path: string, _file: Blob, opts?: { contentType?: string }) => {
            uploads.push({ path, contentType: opts?.contentType });
            return { data: { path }, error: options.storage?.uploadError ? { message: 'bucket unavailable' } : null };
          },
          remove: async (paths: string[]) => {
            removed.push(paths);
            return { data: [], error: null };
          },
          createSignedUrl: async (path: string, seconds: number) => {
            signed.push({ path, seconds });
            const url = options.storage?.signedUrl === undefined ? 'https://files.example/signed?token=abc' : options.storage.signedUrl;
            return url ? { data: { signedUrl: url }, error: null } : { data: null, error: { message: 'nope' } };
          },
        };
      },
    },
  } as unknown as SupabaseClient;

  const ctx: SupabaseContext = { client, limiter: createRateLimiter(), requireUserId: async () => ME };
  return { ctx, rpc, calls, uploads, removed, signed };
}

const photo = (bytes = 1024, type = 'image/jpeg') => new Blob([new Uint8Array(bytes)], { type });
const input = { studentIdRef: '22071A0599', fullName: 'Fatima Sheikh', dateOfBirth: '', document: photo() };
const failure = async (promise: Promise<unknown>) => promise.then(() => null, (error: unknown) => error as { code: string; message: string });

describe('submitting an application', () => {
  it('uploads the photo to the private bucket, then records the application with the same path', async () => {
    const { ctx, calls, uploads } = fakeContext({ rpcReply: { data: verificationRow() } });
    const result = await createVerificationService(ctx).submitApplication({ ...input, note: ' Hello ', ocrUsed: true });

    expect(calls.find((c) => c.method === 'storage.from')?.args).toEqual(['id-documents']);
    expect(uploads).toHaveLength(1);
    expect(uploads[0]!.path).toMatch(new RegExp(`^${ME}/\\d+-[A-Za-z0-9_-]+\\.jpg$`));
    expect(uploads[0]!.contentType).toBe('image/jpeg');

    const call = calls.find((c) => c.method === 'rpc:submit_verification_application')!;
    expect(call.args[0]).toEqual({
      p_student_id_ref: '22071A0599',
      p_note: 'Hello',
      p_applicant_name: 'Fatima Sheikh',
      p_applicant_dob: null,
      p_document_path: uploads[0]!.path,
      p_ocr_used: true,
    });
    expect(result.applicationRef).toBe('SR-ABCD2345');
    // The storage path is private: callers only learn that a document exists.
    expect(result.hasDocument).toBe(true);
    expect(JSON.stringify(result)).not.toContain(ME + '/photo');
  });

  it('checks the details and the photo before any upload', async () => {
    const { ctx, uploads, rpc } = fakeContext();
    const service = createVerificationService(ctx);
    expect(await failure(service.submitApplication({ ...input, fullName: 'A' }))).toMatchObject({ code: 'validation' });
    expect(await failure(service.submitApplication({ ...input, document: photo(1024, 'application/pdf') }))).toMatchObject({ code: 'validation' });
    expect(await failure(service.submitApplication({ ...input, document: photo(0) }))).toMatchObject({ code: 'validation' });
    expect(await failure(service.submitApplication({ ...input, document: photo(2 * 1024 * 1024 + 1) }))).toMatchObject({ code: 'validation' });
    expect(uploads).toHaveLength(0);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('removes the uploaded photo again when the database refuses the application', async () => {
    const { ctx, uploads, removed } = fakeContext({ rpcReply: { error: { code: 'P0001', message: 'Your account is already verified.' } } });
    const error = await failure(createVerificationService(ctx).submitApplication(input));
    expect(error).toMatchObject({ code: 'conflict' });
    expect(removed).toEqual([[uploads[0]!.path]]);
  });

  it('never calls the database when the upload fails, and shows a safe message', async () => {
    const { ctx, rpc } = fakeContext({ storage: { uploadError: true } });
    const error = await failure(createVerificationService(ctx).submitApplication(input));
    expect(error).toMatchObject({ code: 'unknown' });
    expect(error!.message).not.toMatch(/bucket/);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('limits repeated submissions from one browser', async () => {
    const { ctx } = fakeContext({ rpcReply: { data: verificationRow() } });
    const service = createVerificationService(ctx);
    for (let i = 0; i < 5; i += 1) await service.submitApplication(input);
    expect(await failure(service.submitApplication(input))).toMatchObject({ code: 'rate_limited' });
  });

  it('re-uploads only the document', async () => {
    const { ctx, calls, uploads } = fakeContext({ rpcReply: { data: verificationRow() } });
    await createVerificationService(ctx).reuploadDocument(photo(1024, 'image/webp'));
    expect(uploads[0]!.path).toMatch(/\.webp$/);
    expect(calls.find((c) => c.method === 'rpc:reupload_verification_document')!.args[0]).toEqual({ p_document_path: uploads[0]!.path });
  });
});

describe('tracking', () => {
  const payload = {
    applicationRef: 'SR-ABCD2345',
    stage: 'under_review',
    submittedAt: '2026-10-23T08:00:00Z',
    updatedAt: '2026-10-23T09:00:00Z',
    reviewStartedAt: '2026-10-23T09:00:00Z',
    reviewedAt: null,
    rejectionCode: null,
    rejectionReason: null,
    canReupload: false,
  };

  it('normalises the ID and sends it with the contact', async () => {
    const { ctx, calls } = fakeContext({ rpcReply: { data: payload } });
    const result = await createVerificationService(ctx).track({ ref: ' sr-abcd2345 ', contact: '  me@example.com ' });
    expect(calls.find((c) => c.method === 'rpc:track_application')!.args[0]).toEqual({ p_ref: 'SR-ABCD2345', p_contact: 'me@example.com' });
    expect(result).toMatchObject({ applicationRef: 'SR-ABCD2345', stage: 'under_review', canReupload: false });
  });

  it('answers a miss with a single "not found" message', async () => {
    const { ctx } = fakeContext({ rpcReply: { data: null } });
    const error = await failure(createVerificationService(ctx).track({ ref: 'SR-ABCD2345', contact: 'wrong@example.com' }));
    expect(error).toMatchObject({ code: 'not_found' });
    expect(error!.message).toMatch(/Check the ID and the email or phone/);
  });

  it('refuses malformed input without calling the database', async () => {
    const { ctx, rpc } = fakeContext();
    const service = createVerificationService(ctx);
    expect(await failure(service.track({ ref: 'nonsense', contact: 'me@example.com' }))).toMatchObject({ code: 'validation' });
    expect(await failure(service.track({ ref: 'SR-ABCD2345', contact: 'abc' }))).toMatchObject({ code: 'validation' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('turns the server-side rate limit into the friendly message', async () => {
    const { ctx } = fakeContext({ rpcReply: { error: { code: '53400', message: 'too many' } } });
    expect(await failure(createVerificationService(ctx).track({ ref: 'SR-ABCD2345', contact: 'me@example.com' }))).toMatchObject({ code: 'rate_limited' });
  });
});

describe('the administrator queue', () => {
  const queueRow = {
    user_id: OTHER,
    application_ref: 'SR-ABCD2345',
    applicant_name: null,
    full_name: 'Fatima Sheikh',
    email: 'fatima@example.com',
    role: 'student',
    email_domain: 'example.com',
    student_id_ref: '22071A0599',
    status: 'pending',
    review_requested: true,
    review_started_at: '2026-10-23T09:00:00Z',
    submitted_at: '2026-10-23T08:00:00Z',
    reviewed_at: null,
    tags: null,
    rejection_code: null,
    has_document: true,
    ocr_used: true,
    account_status: 'active',
  };

  it('maps queue rows and works out the stage', async () => {
    const { ctx } = fakeContext({ tableReply: { data: [queueRow], count: 31 } });
    const result = await createAdminService(ctx).listApplications({ page: 2, pageSize: 10 });
    expect(result).toMatchObject({ total: 31, page: 2, pageSize: 10, hasMore: true });
    expect(result.items[0]).toMatchObject({ userId: OTHER, fullName: 'Fatima Sheikh', stage: 'under_review', tags: [], hasDocument: true, ocrUsed: true });
  });

  it('turns each filter into the matching query', async () => {
    const { ctx, calls } = fakeContext({ tableReply: { data: [], count: 0 } });
    await createAdminService(ctx).listApplications({
      page: 1,
      pageSize: 25,
      stage: 'submitted',
      from: '2026-10-01',
      to: '2026-10-23',
      domain: ' Example.com ',
      role: 'student',
      tag: 'Priority',
      query: 'fatima',
    });
    const used = calls.filter((c) => c.table === 'application_queue');
    const has = (method: string, ...args: unknown[]) => used.some((c) => c.method === method && JSON.stringify(c.args) === JSON.stringify(args));
    expect(has('eq', 'status', 'pending')).toBe(true);
    expect(has('eq', 'review_requested', true)).toBe(true);
    expect(has('is', 'review_started_at', null)).toBe(true);
    expect(has('eq', 'email_domain', 'example.com')).toBe(true);
    expect(has('eq', 'role', 'student')).toBe(true);
    expect(has('contains', 'tags', ['priority'])).toBe(true);
    expect(used.some((c) => c.method === 'gte' && c.args[0] === 'submitted_at')).toBe(true);
    expect(used.some((c) => c.method === 'lte' && c.args[0] === 'submitted_at')).toBe(true);
    expect(used.some((c) => c.method === 'or' && String(c.args[0]).includes('application_ref.ilike.%fatima%'))).toBe(true);
    expect(has('range', 0, 24)).toBe(true);
  });

  it('asks for rejected and approved applications by status', async () => {
    const { ctx, calls } = fakeContext({ tableReply: { data: [], count: 0 } });
    const admin = createAdminService(ctx);
    await admin.listApplications({ page: 1, pageSize: 5, stage: 'action_required' });
    await admin.listApplications({ page: 1, pageSize: 5, stage: 'approved' });
    const statuses = calls.filter((c) => c.method === 'eq' && c.args[0] === 'status').map((c) => c.args[1]);
    expect(statuses).toEqual(['rejected', 'verified']);
  });

  it('returns nothing, without a query, for a tag that could never exist', async () => {
    const { ctx, calls } = fakeContext();
    const result = await createAdminService(ctx).listApplications({ page: 1, pageSize: 5, tag: '<b>' });
    expect(result.items).toEqual([]);
    expect(calls.filter((c) => c.method === 'range')).toHaveLength(0);
  });

  it('forwards reviews with the standard reason code and checks input first', async () => {
    const { ctx, calls, rpc } = fakeContext({ rpcReply: { data: verificationRow({ status: 'rejected', rejection_code: 'expired_id' }) } });
    const admin = createAdminService(ctx);

    expect(await failure(admin.reviewApplication(OTHER, { decision: 'reject' }))).toMatchObject({ code: 'validation' });
    expect(await failure(admin.reviewApplication(OTHER, { decision: 'reject', reasonCode: 'other' }))).toMatchObject({ code: 'validation' });
    expect(await failure(admin.reviewApplication('not-a-uuid', { decision: 'approve' }))).toMatchObject({ code: 'not_found' });
    expect(rpc).not.toHaveBeenCalled();

    await admin.reviewApplication(OTHER, { decision: 'reject', reasonCode: 'expired_id', note: ' Expired in 2025 ' });
    await admin.reviewApplication(OTHER, { decision: 'approve', reasonCode: 'expired_id' });
    const sent = calls.filter((c) => c.method === 'rpc:admin_review_application').map((c) => c.args[0]);
    expect(sent).toEqual([
      { p_user_id: OTHER, p_decision: 'reject', p_reason_code: 'expired_id', p_note: 'Expired in 2025' },
      { p_user_id: OTHER, p_decision: 'approve', p_reason_code: null, p_note: null }, // a stray reason never rides along with an approval
    ]);
  });

  it('sends bulk decisions in one call, de-duplicated and limited to 100', async () => {
    const { ctx, calls } = fakeContext({ rpcReply: { data: { processed: 1, failed: [] } } });
    const admin = createAdminService(ctx);
    expect(await admin.bulkReview([OTHER, OTHER], { decision: 'approve' })).toEqual({ processed: 1, failed: [] });
    expect(calls.find((c) => c.method === 'rpc:admin_bulk_review')!.args[0]).toEqual({ p_user_ids: [OTHER], p_decision: 'approve', p_reason_code: null, p_note: null });

    const many = Array.from({ length: 101 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
    expect(await failure(admin.bulkReview(many, { decision: 'approve' }))).toMatchObject({ code: 'validation' });
    expect(await failure(admin.bulkReview([], { decision: 'approve' }))).toMatchObject({ code: 'validation' });
    expect(await failure(admin.bulkReview([OTHER], { decision: 'reject' }))).toMatchObject({ code: 'validation' });
  });

  it('adds and removes tags in their normalised form', async () => {
    const { ctx, calls } = fakeContext({ rpcReply: { data: 1 } });
    const admin = createAdminService(ctx);
    expect(await admin.tagApplications([OTHER], '  Needs Check ')).toBe(1);
    await admin.tagApplications([OTHER], 'needs check', true);
    expect(calls.filter((c) => c.method === 'rpc:admin_tag_applications').map((c) => c.args[0])).toEqual([
      { p_user_ids: [OTHER], p_tag: 'needs check', p_remove: false },
      { p_user_ids: [OTHER], p_tag: 'needs check', p_remove: true },
    ]);
    expect(await failure(admin.tagApplications([OTHER], 'x'))).toMatchObject({ code: 'validation' });
  });

  it('opens documents through a 15-minute signed link', async () => {
    const { ctx, signed } = fakeContext({ tableReply: { data: { document_path: `${OTHER}/photo.jpg` } } });
    const link = await createAdminService(ctx).getApplicationDocument(OTHER);
    expect(signed).toEqual([{ path: `${OTHER}/photo.jpg`, seconds: 900 }]);
    expect(link?.url).toBe('https://files.example/signed?token=abc');
    const remaining = new Date(link!.expiresAt).getTime() - Date.now();
    expect(remaining).toBeGreaterThan(14 * 60 * 1000);
    expect(remaining).toBeLessThanOrEqual(15 * 60 * 1000);
  });

  it('returns null when there is no document, and a safe error when signing fails', async () => {
    expect(await createAdminService(fakeContext({ tableReply: { data: { document_path: null } } }).ctx).getApplicationDocument(OTHER)).toBeNull();
    const broken = fakeContext({ tableReply: { data: { document_path: `${OTHER}/photo.jpg` } }, storage: { signedUrl: null } });
    expect(await failure(createAdminService(broken.ctx).getApplicationDocument(OTHER))).toMatchObject({ code: 'unknown' });
  });

  it('shows who did what, from where', async () => {
    const audit = [
      { id: 'a1', actor_id: OTHER, action: 'verification.approved', detail: null, ip_address: '203.0.113.9', created_at: '2026-10-23T10:00:00Z' },
      { id: 'a2', actor_id: null, action: 'verification.submitted', detail: 'SR-ABCD2345', ip_address: null, created_at: '2026-10-23T08:00:00Z' },
    ];
    const { ctx } = fakeContext({ tableReply: (table) => (table === 'audit_log' ? { data: audit } : { data: [{ id: OTHER, full_name: 'Admin Person' }] }) });
    const entries = await createAdminService(ctx).getApplicationAudit(ME);
    expect(entries.map((entry) => entry.actorName)).toEqual(['Admin Person', 'System']);
    expect(entries[0]).toMatchObject({ action: 'verification.approved', ipAddress: '203.0.113.9' });
  });

  it('never lets a null trend break the statistics panel', async () => {
    const stats = { total: 3, pending: 1, underReview: 0, approved: 1, rejected: 1, approvalRate: 50, avgProcessingHours: 2.5, trend: null };
    const result = await createAdminService(fakeContext({ rpcReply: { data: stats } }).ctx).getApplicationStats();
    expect(result.trend).toEqual([]);
    expect(result.approvalRate).toBe(50);
  });

  it('shows a server-side refusal as forbidden, without engine details', async () => {
    const { ctx } = fakeContext({ rpcReply: { error: { code: '42501', message: 'permission denied for function admin_bulk_review' } } });
    const error = await failure(createAdminService(ctx).bulkReview([OTHER], { decision: 'approve' }));
    expect(error).toMatchObject({ code: 'forbidden' });
    expect(error!.message).not.toMatch(/admin_bulk_review/);
  });
});
