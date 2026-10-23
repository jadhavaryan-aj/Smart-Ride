// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TestDb } from './harness';

/**
 * Verification applications against the real SQL: submission, Application IDs, the public status lookup,
 * the review workflow (single and bulk), tags, audit entries with IP addresses, rate limits and the outbox.
 */

const FORBIDDEN = '42501';
const INVALID = 'P0001';
const RATE_LIMITED = '53400';
const REF = /^SR-[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{8}$/;

let db: TestDb;
let admin: string;
let applicant: string;

beforeAll(async () => {
  db = await TestDb.create();
}, 60_000);

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  await db.reset();
  admin = await db.createUser('Admin');
  await db.makeAdmin(admin);
  applicant = await db.createUser('Student', { email: 'student.one@example.com', phone: '+91 98123 45678', fullName: 'Student One' });
});

interface Verification {
  user_id: string;
  application_ref: string | null;
  status: string;
  review_requested: boolean;
  review_started_at: string | null;
  rejection_code: string | null;
  rejection_reason: string | null;
  applicant_name: string | null;
  document_path: string | null;
  tags: string[];
  ocr_used: boolean;
}

const documentFor = (userId: string, name = 'id-1.jpg') => `${userId}/${name}`;

const apply = (userId: string, overrides: Record<string, unknown> = {}) =>
  db.as(userId, () =>
    db.rpc<Verification>('submit_verification_application', {
      p_student_id_ref: '22071A0501',
      p_note: 'Can show my ID card',
      p_applicant_name: 'Student One',
      p_applicant_dob: '2004-05-17',
      p_document_path: documentFor(userId),
      p_ocr_used: true,
      ...overrides,
    }),
  );

const verificationOf = async (userId: string) => (await db.owner<Verification>('select * from public.campus_verifications where user_id = $1', [userId]))[0]!;
const outbox = (userId: string) =>
  db.owner<{ channel: string; template: string; to_address: string; subject: string | null; body: string; link: string | null; status: string }>(
    'select channel, template, to_address, subject, body, link, status from public.notification_outbox where user_id = $1 order by created_at, channel',
    [userId],
  );
const audit = () => db.owner<{ actor_id: string; action: string; target_id: string; target_application_id: string | null; detail: string | null; ip_address: string | null }>(
  'select actor_id, action, target_id, target_application_id, detail, ip_address from public.audit_log order by created_at, id',
);

const makeApplicants = async (count: number) => {
  const ids: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const id = await db.createUser(`Applicant${i}`, { email: `applicant${i}@example.com`, phone: `+91 9800000${String(100 + i)}` });
    await apply(id);
    ids.push(id);
  }
  return ids;
};

describe('submitting an application', () => {
  it('stores the details, issues an Application ID and tells the member', async () => {
    const row = await apply(applicant);
    expect(row.application_ref).toMatch(REF);
    expect(row).toMatchObject({ status: 'pending', review_requested: true, applicant_name: 'Student One', ocr_used: true, document_path: documentFor(applicant) });

    const [profile] = await db.owner<{ verification_status: string }>('select verification_status from public.profiles where id = $1', [applicant]);
    expect(profile?.verification_status).toBe('pending');

    const notes = await db.owner<{ title: string; body: string; data: Record<string, string> }>('select title, body, data from public.notifications where user_id = $1', [applicant]);
    expect(notes.map((n) => n.title)).toContain('Application submitted');
    expect(notes.find((n) => n.title === 'Application submitted')?.data.applicationRef).toBe(row.application_ref);

    // An e-mail and an SMS are queued for the outbox worker, both pointing at the tracking page.
    const queued = await outbox(applicant);
    expect(queued.map((m) => `${m.channel}:${m.template}`)).toEqual(['email:application_submitted', 'sms:application_submitted']);
    expect(queued[0]).toMatchObject({ to_address: 'student.one@example.com', status: 'queued' });
    expect(queued[0]!.link).toBe(`https://smartride-beta.vercel.app/track?ref=${row.application_ref}`);
    expect(queued[1]!.to_address).toBe('+91 98123 45678');
  });

  it('keeps the same Application ID when the member submits again', async () => {
    const first = await apply(applicant);
    const second = await apply(applicant, { p_document_path: documentFor(applicant, 'id-2.jpg') });
    expect(second.application_ref).toBe(first.application_ref);
    expect(second.document_path).toBe(documentFor(applicant, 'id-2.jpg'));
  });

  it('rejects documents outside the member’s own folder and missing documents', async () => {
    const other = await db.createUser('Other');
    expect((await db.rejects(() => apply(applicant, { p_document_path: documentFor(other) }))).code).toBe(INVALID);
    expect((await db.rejects(() => apply(applicant, { p_document_path: null }))).code).toBe(INVALID);
    expect((await db.rejects(() => apply(applicant, { p_document_path: `${applicant}/../x.jpg` }))).code).toBe(INVALID);
    expect((await verificationOf(applicant)).application_ref).toBeNull();
  });

  it('validates the ID reference, the name and the date of birth', async () => {
    expect((await db.rejects(() => apply(applicant, { p_student_id_ref: 'x' }))).code).toBe(INVALID);
    expect((await db.rejects(() => apply(applicant, { p_student_id_ref: 'bad id!' }))).code).toBe(INVALID);
    expect((await db.rejects(() => apply(applicant, { p_applicant_name: ' ' }))).code).toBe(INVALID);
    expect((await db.rejects(() => apply(applicant, { p_applicant_dob: '2999-01-01' }))).code).toBe(INVALID);
    expect(await apply(applicant, { p_applicant_dob: null })).toMatchObject({ status: 'pending' });
  });

  it('does not let a verified member apply, or a visitor', async () => {
    await db.as(admin, () => db.rpc('admin_review_application', { p_user_id: applicant, p_decision: 'approve' }));
    expect((await db.rejects(() => apply(applicant))).code).toBe(INVALID);
    expect((await db.rejects(() => db.asAnon(() => db.rpc('submit_verification_application', { p_student_id_ref: '22071A0501', p_note: null, p_applicant_name: 'A B', p_applicant_dob: null, p_document_path: 'x/y.jpg' })))).code).toBe(FORBIDDEN);
  });

  it('allows five applications per member per hour, then slows down', async () => {
    for (let i = 0; i < 5; i += 1) await apply(applicant);
    expect((await db.rejects(() => apply(applicant))).code).toBe(RATE_LIMITED);
  });

  it('limits a whole network more generously than a single member', async () => {
    await db.fromIp('203.0.113.7');
    const ids = await makeApplicants(4);
    // 4 members x 5 = 20 submissions from one address; the 21st is refused even for a fresh member.
    for (const id of ids) for (let i = 0; i < 4; i += 1) await apply(id);
    const late = await db.createUser('Late', { email: 'late@example.com' });
    expect((await db.rejects(() => apply(late))).code).toBe(RATE_LIMITED);
  });

  it('records the caller’s address and the application in the audit trail', async () => {
    await db.fromIp('198.51.100.20');
    const row = await apply(applicant);
    const entries = await audit();
    expect(entries).toEqual([
      expect.objectContaining({ actor_id: applicant, action: 'verification.submitted', target_id: applicant, target_application_id: expect.any(String), detail: row.application_ref, ip_address: '198.51.100.20' }),
    ]);
  });

  it('still issues an Application ID through the original submit_manual_review', async () => {
    const row = await db.as(applicant, () => db.rpc<Verification>('submit_manual_review', { p_student_id_ref: '22071A0502', p_note: null }));
    expect(row.application_ref).toMatch(REF);
    expect(row.review_requested).toBe(true);
  });
});

describe('tracking an application without an account', () => {
  let ref: string;

  beforeEach(async () => {
    ref = (await apply(applicant)).application_ref!;
  });

  const track = (r: string, contact: string) => db.asAnon(() => db.rpc<Record<string, unknown> | null>('track_application', { p_ref: r, p_contact: contact }));

  it('answers to the sign-up e-mail (any case) or the phone number (any formatting)', async () => {
    expect(await track(ref.toLowerCase(), 'STUDENT.ONE@example.com')).toMatchObject({ applicationRef: ref, stage: 'submitted', canReupload: false });
    expect(await track(ref, '98123 45678')).toMatchObject({ applicationRef: ref, stage: 'submitted' });
    expect(await track(ref, '+919812345678')).toMatchObject({ applicationRef: ref });
  });

  it('gives the same empty answer for a wrong contact and an unknown ID', async () => {
    expect(await track(ref, 'someone.else@example.com')).toBeNull();
    expect(await track('SR-ZZZZZZZZ', 'student.one@example.com')).toBeNull();
    expect(await track(ref, '12345')).toBeNull();
  });

  it('refuses malformed input and shares no personal details', async () => {
    expect((await db.rejects(() => track('nonsense', 'student.one@example.com'))).code).toBe(INVALID);
    expect((await db.rejects(() => track(ref, 'ab'))).code).toBe(INVALID);
    const found = (await track(ref, 'student.one@example.com'))!;
    expect(Object.keys(found).sort()).toEqual(['applicationRef', 'canReupload', 'rejectionCode', 'rejectionReason', 'reviewStartedAt', 'reviewedAt', 'stage', 'submittedAt', 'updatedAt']);
  });

  it('counts failed guesses, so an application cannot be brute-forced', async () => {
    for (let i = 0; i < 10; i += 1) expect(await track(ref, `guess${i}@example.com`)).toBeNull();
    // Even the right answer is refused now: the limit is per Application ID.
    expect((await db.rejects(() => track(ref, 'student.one@example.com'))).code).toBe(RATE_LIMITED);
  });

  it('limits lookups per network address', async () => {
    await db.fromIp('192.0.2.55');
    for (let i = 0; i < 20; i += 1) expect(await track(`SR-TESTAAA${String.fromCharCode(65 + i)}`, 'nobody@example.com')).toBeNull();
    expect((await db.rejects(() => track(ref, 'student.one@example.com'))).code).toBe(RATE_LIMITED);
  });

  it('does not expose the application tables or the rate-limit and outbox tables to visitors or members', async () => {
    expect(await db.asAnon(() => db.sql('select * from public.campus_verifications').catch(() => 'denied'))).toBe('denied');
    for (const table of ['rate_limit_events', 'notification_outbox']) {
      expect((await db.rejects(() => db.asAnon(() => db.sql(`select * from public.${table}`)))).code).toBe(FORBIDDEN);
      expect((await db.rejects(() => db.as(applicant, () => db.sql(`select * from public.${table}`)))).code).toBe(FORBIDDEN);
    }
    expect((await db.rejects(() => db.asAnon(() => db.rpc('admin_application_stats')))).code).toBe(FORBIDDEN);
    expect((await db.rejects(() => db.as(applicant, () => db.rpc('_rate_limit', { p_bucket: 'x', p_subject: 'y', p_max: 1, p_window: '1 hour' })))).code).toBe(FORBIDDEN);
  });
});

describe('reviewing an application', () => {
  let ref: string;

  beforeEach(async () => {
    ref = (await apply(applicant)).application_ref!;
  });

  const review = (decision: string, code: string | null = null, note: string | null = null, userId = applicant) =>
    db.as(admin, () => db.rpc<Verification>('admin_review_application', { p_user_id: userId, p_decision: decision, p_reason_code: code, p_note: note }));

  it('moves to “under review” once, and only for administrators', async () => {
    expect((await db.rejects(() => db.as(applicant, () => db.rpc('admin_start_review', { p_user_id: applicant })))).code).toBe(FORBIDDEN);
    const started = await db.as(admin, () => db.rpc<Verification>('admin_start_review', { p_user_id: applicant }));
    expect(started.review_started_at).not.toBeNull();
    await db.as(admin, () => db.rpc('admin_start_review', { p_user_id: applicant })); // opening it again changes nothing
    const titles = (await db.owner<{ title: string }>('select title from public.notifications where user_id = $1', [applicant])).map((n) => n.title);
    expect(titles.filter((t) => t === 'Your application is under review')).toHaveLength(1);
    const tracked = await db.asAnon(() => db.rpc<{ stage: string }>('track_application', { p_ref: ref, p_contact: 'student.one@example.com' }));
    expect(tracked.stage).toBe('under_review');
  });

  it('approves: verified member, notified, audited and queued for e-mail', async () => {
    await db.fromIp('203.0.113.9');
    const row = await review('approve', null, 'Checked against the register');
    expect(row).toMatchObject({ status: 'verified', review_requested: false });
    const [profile] = await db.owner<{ verification_status: string }>('select verification_status from public.profiles where id = $1', [applicant]);
    expect(profile?.verification_status).toBe('verified');
    expect((await outbox(applicant)).map((m) => m.template)).toContain('application_approved');
    const last = (await audit()).at(-1)!;
    expect(last).toMatchObject({ actor_id: admin, action: 'verification.approved', target_id: applicant, detail: 'Checked against the register', ip_address: '203.0.113.9' });
    expect(last.target_application_id).not.toBeNull();
    const tracked = await db.asAnon(() => db.rpc<{ stage: string }>('track_application', { p_ref: ref, p_contact: 'student.one@example.com' }));
    expect(tracked.stage).toBe('approved');
  });

  it.each([
    ['document_unreadable', /unreadable or blurry/],
    ['expired_id', /has expired/],
    ['name_mismatch', /does not match/],
    ['ineligible_applicant', /not eligible/],
  ])('rejects with the preset reason %s and sends a re-upload link', async (code, wording) => {
    const row = await review('reject', code, 'Please retake it in daylight');
    expect(row).toMatchObject({ status: 'rejected', rejection_code: code, review_requested: false });
    expect(row.rejection_reason).toMatch(wording);
    expect(row.rejection_reason).toContain('Please retake it in daylight');

    const mail = (await outbox(applicant)).find((m) => m.template === 'application_action_required' && m.channel === 'email')!;
    expect(mail.body).toMatch(wording);
    expect(mail.link).toBe('https://smartride-beta.vercel.app/verify?reupload=1');
    const tracked = await db.asAnon(() => db.rpc<{ stage: string; canReupload: boolean; rejectionCode: string }>('track_application', { p_ref: ref, p_contact: 'student.one@example.com' }));
    expect(tracked).toMatchObject({ stage: 'action_required', canReupload: true, rejectionCode: code });
  });

  it('requires a reason code, and a note when the reason is “other”', async () => {
    expect((await db.rejects(() => review('reject'))).code).toBe(INVALID);
    expect((await db.rejects(() => review('reject', 'made_up'))).code).toBe(INVALID);
    expect((await db.rejects(() => review('reject', 'other'))).code).toBe(INVALID);
    expect((await review('reject', 'other', 'Photo is of the wrong card')).rejection_reason).toBe('Photo is of the wrong card');
    expect((await db.rejects(() => review('maybe'))).code).toBe(INVALID);
    expect((await db.rejects(() => review('approve', null, null, '00000000-0000-0000-0000-000000000000'))).code).toBe('P0002');
  });

  it('lets the member replace only the document after an “action required”', async () => {
    expect((await db.rejects(() => db.as(applicant, () => db.rpc('reupload_verification_document', { p_document_path: documentFor(applicant, 'id-2.jpg') })))).code).toBe(INVALID);
    await review('reject', 'document_unreadable');
    const row = await db.as(applicant, () => db.rpc<Verification>('reupload_verification_document', { p_document_path: documentFor(applicant, 'id-2.jpg') }));
    expect(row).toMatchObject({ status: 'pending', review_requested: true, rejection_code: null, rejection_reason: null, document_path: documentFor(applicant, 'id-2.jpg'), applicant_name: 'Student One' });
    expect(row.application_ref).toBe(ref);
    expect((await audit()).map((a) => a.action)).toEqual(['verification.submitted', 'verification.rejected', 'verification.reuploaded']);
    expect((await db.rejects(() => db.as(applicant, () => db.rpc('reupload_verification_document', { p_document_path: documentFor(admin) })))).code).toBe(INVALID);
  });

  it('keeps the old admin_set_verification working', async () => {
    await db.as(admin, () => db.rpc('admin_set_verification', { p_user_id: applicant, p_status: 'verified', p_reason: null }));
    expect((await verificationOf(applicant)).status).toBe('verified');
    expect((await audit()).at(-1)).toMatchObject({ action: 'verification.verified' });
  });

  it('shows administrators the audit history of one application, and nobody else', async () => {
    await db.as(admin, () => db.rpc('admin_start_review', { p_user_id: applicant }));
    await review('reject', 'expired_id');
    const rows = await db.as(admin, () => db.sql<{ action: string }>('select action from public.audit_log where target_id = $1 order by created_at, id', [applicant]));
    expect(rows.map((r) => r.action)).toEqual(['verification.submitted', 'verification.review_started', 'verification.rejected']);
    expect(await db.as(applicant, () => db.sql('select * from public.audit_log'))).toEqual([]);
  });
});

describe('bulk review and tags', () => {
  it('approves many applications at once and reports the ones it could not process', async () => {
    const ids = await makeApplicants(3);
    const result = await db.as(admin, () =>
      db.rpc<{ processed: number; failed: Array<{ userId: string; message: string }> }>('admin_bulk_review', {
        p_user_ids: [...ids, '00000000-0000-0000-0000-000000000000'],
        p_decision: 'approve',
        p_reason_code: null,
        p_note: null,
      }),
    );
    expect(result.processed).toBe(3);
    expect(result.failed).toHaveLength(1);
    expect(result.failed[0]!.userId).toBe('00000000-0000-0000-0000-000000000000');
    for (const id of ids) expect((await verificationOf(id)).status).toBe('verified');
    expect((await audit()).filter((a) => a.action === 'verification.approved')).toHaveLength(3);
  });

  it('rejects many with one standard reason and notifies each member', async () => {
    const ids = await makeApplicants(2);
    await db.as(admin, () => db.rpc('admin_bulk_review', { p_user_ids: ids, p_decision: 'reject', p_reason_code: 'name_mismatch', p_note: null }));
    for (const id of ids) {
      expect(await verificationOf(id)).toMatchObject({ status: 'rejected', rejection_code: 'name_mismatch' });
      expect((await outbox(id)).map((m) => m.template)).toContain('application_action_required');
    }
  });

  it('checks the request before touching anything', async () => {
    const ids = await makeApplicants(2);
    const bulk = (args: Record<string, unknown>) => db.as(admin, () => db.rpc('admin_bulk_review', { p_user_ids: ids, p_decision: 'reject', p_reason_code: null, p_note: null, ...args }));
    expect((await db.rejects(() => bulk({}))).code).toBe(INVALID);
    expect((await db.rejects(() => bulk({ p_reason_code: 'other' }))).code).toBe(INVALID);
    expect((await db.rejects(() => bulk({ p_user_ids: [] }))).code).toBe(INVALID);
    expect((await db.rejects(() => bulk({ p_user_ids: Array.from({ length: 101 }, (_, i) => `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`) }))).code).toBe(INVALID);
    expect((await db.rejects(() => bulk({ p_decision: 'reset' }))).code).toBe(INVALID);
    expect((await db.rejects(() => db.as(applicant, () => db.rpc('admin_bulk_review', { p_user_ids: ids, p_decision: 'approve', p_reason_code: null, p_note: null })))).code).toBe(FORBIDDEN);
    for (const id of ids) expect((await verificationOf(id)).status).toBe('pending');
  });

  it('adds, de-duplicates, limits and removes tags', async () => {
    const [a, b] = await makeApplicants(2);
    const tag = (userIds: string[], name: string, remove = false) => db.as(admin, () => db.rpc<number>('admin_tag_applications', { p_user_ids: userIds, p_tag: name, p_remove: remove }));
    expect(await tag([a!, b!], 'Hostel')).toBe(2);
    expect(await tag([a!, b!], 'hostel')).toBe(0); // already tagged (tags are lower-case)
    expect((await verificationOf(a!)).tags).toEqual(['hostel']);
    for (const name of ['t2', 't3', 't4', 't5']) await tag([a!], name);
    expect(await tag([a!], 'one-too-many')).toBe(0);
    expect((await verificationOf(a!)).tags).toHaveLength(5);
    expect(await tag([a!], 'hostel', true)).toBe(1);
    expect((await verificationOf(a!)).tags).not.toContain('hostel');
    expect((await db.rejects(() => tag([a!], 'x'))).code).toBe(INVALID);
    expect((await db.rejects(() => tag([a!], '<script>'))).code).toBe(INVALID);
    expect((await db.rejects(() => db.as(applicant, () => db.rpc('admin_tag_applications', { p_user_ids: [a], p_tag: 'vip', p_remove: false })))).code).toBe(FORBIDDEN);
  });
});

describe('application statistics', () => {
  it('summarises the queue, approval rate, processing time and a 30-day trend', async () => {
    const ids = await makeApplicants(4);
    await db.as(admin, () => db.rpc('admin_start_review', { p_user_id: ids[0] }));
    await db.as(admin, () => db.rpc('admin_review_application', { p_user_id: ids[1], p_decision: 'approve', p_reason_code: null, p_note: null }));
    await db.as(admin, () => db.rpc('admin_review_application', { p_user_id: ids[2], p_decision: 'reject', p_reason_code: 'expired_id', p_note: null }));
    // Make one application look two hours old so the processing time is measurable.
    await db.owner(`update public.campus_verifications set submitted_at = now() - interval '2 hours' where user_id = $1`, [ids[1]]);

    const stats = await db.as(admin, () =>
      db.rpc<{ total: number; pending: number; underReview: number; approved: number; rejected: number; approvalRate: number | null; avgProcessingHours: number | null; trend: Array<{ date: string; submitted: number; approved: number }> }>('admin_application_stats'),
    );
    expect(stats).toMatchObject({ total: 4, pending: 2, underReview: 1, approved: 1, rejected: 1, approvalRate: 50 });
    expect(stats.avgProcessingHours).toBeGreaterThanOrEqual(1.9);
    expect(stats.trend).toHaveLength(30);
    const today = stats.trend.at(-1)!;
    expect(today.submitted).toBe(4);
    expect(today.approved).toBe(1);
    expect((await db.rejects(() => db.as(applicant, () => db.rpc('admin_application_stats')))).code).toBe(FORBIDDEN);
  });

  it('reports an empty queue without dividing by zero', async () => {
    const stats = await db.as(admin, () => db.rpc<{ total: number; approvalRate: number | null; avgProcessingHours: number | null }>('admin_application_stats'));
    expect(stats).toMatchObject({ total: 0, approvalRate: null, avgProcessingHours: null });
  });
});

describe('the administrators’ queue view', () => {
  it('lists applications (and only applications) with the member’s details for administrators', async () => {
    const [first] = await makeApplicants(2);
    const bystander = await db.createUser('Bystander', { email: 'bystander@example.com' }); // never applied
    const rows = await db.as(admin, () => db.sql<{ user_id: string; full_name: string; email: string; role: string; has_document: boolean; application_ref: string }>('select * from public.application_queue order by email'));
    expect(rows.map((r) => r.email)).toEqual(['applicant0@example.com', 'applicant1@example.com']);
    expect(rows.find((r) => r.user_id === first)).toMatchObject({ role: 'student', has_document: true });
    expect(rows.every((r) => REF.test(r.application_ref))).toBe(true);
    expect(rows.some((r) => r.user_id === bystander)).toBe(false);
    // The queue never exposes where the document is stored.
    expect(Object.keys(rows[0]!)).not.toContain('document_path');
  });

  it('shows a member nothing but their own application, and visitors nothing at all', async () => {
    const [first, second] = await makeApplicants(2);
    expect((await db.as(first!, () => db.sql<{ user_id: string }>('select user_id from public.application_queue'))).map((r) => r.user_id)).toEqual([first]);
    expect((await db.as(second!, () => db.sql<{ user_id: string }>('select user_id from public.application_queue'))).map((r) => r.user_id)).toEqual([second]);
    expect((await db.rejects(() => db.asAnon(() => db.sql('select * from public.application_queue')))).code).toBe(FORBIDDEN);
  });
});

describe('housekeeping', () => {
  it('purges old rate-limit rows and delivered notifications but keeps recent ones', async () => {
    await apply(applicant);
    await db.owner(`insert into public.rate_limit_events (bucket, subject, created_at) values ('old', 'x', now() - interval '2 days')`);
    await db.owner(`update public.notification_outbox set status = 'sent', created_at = now() - interval '40 days' where channel = 'sms'`);
    await db.owner('select public.run_maintenance()');
    expect(await db.owner(`select 1 from public.rate_limit_events where bucket = 'old'`)).toEqual([]);
    expect((await db.owner('select 1 from public.rate_limit_events where bucket = \'apply-user\'')).length).toBeGreaterThan(0);
    expect((await outbox(applicant)).map((m) => m.channel)).toEqual(['email']);
  });
});
