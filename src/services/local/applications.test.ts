import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isApiError } from '@/lib/errors';
import { addDays, toLocalDateString } from '@/lib/time';
import { MemoryStorage } from './db';
import { createLocalApi, type LocalSmartRideApi } from './index';

let api: LocalSmartRideApi;
const now = () => new Date();

beforeEach(() => {
  api = createLocalApi({
    storage: new MemoryStorage(),
    sessionStorage: new MemoryStorage(),
    startScheduler: false,
    latencyMs: 0,
    clock: now,
  });
});

afterEach(() => api.dispose());

async function rejection(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('Expected the promise to reject');
}

const idPhoto = (bytes = 2048, type = 'image/jpeg') => new Blob([new Uint8Array(bytes)], { type });

async function signUp(name: string, email: string) {
  await api.auth.signUp({ fullName: name, email, password: 'Passw0rdSecure', role: 'student', phone: '9876543210' });
}

async function applyAs(name: string, email: string, studentIdRef = '22071A0501') {
  await signUp(name, email);
  const application = await api.verification.submitApplication({ studentIdRef, fullName: name, dateOfBirth: '2004-06-01', document: idPhoto() });
  return { application, userId: (await api.profiles.getMe()).id };
}

describe('submitting an application', () => {
  it('returns an Application ID the member can track', async () => {
    const { application } = await applyAs('Nisha Rao', 'nisha@example.com');
    expect(application.applicationRef).toMatch(/^SR-[A-Z0-9]{8}$/);
    expect(application.status).toBe('pending');
    expect(application.hasDocument).toBe(true);
    expect(application.applicantName).toBe('Nisha Rao');
    expect(application.applicantDob).toBe('2004-06-01');

    const notes = await api.notifications.list({ page: 1, pageSize: 5 });
    expect(notes.items[0]?.title).toBe('Application submitted');
    expect(notes.items[0]?.data.applicationRef).toBe(application.applicationRef);
  });

  it('validates the details and the photo before accepting anything', async () => {
    await signUp('Careful Person', 'careful@example.com');
    const base = { studentIdRef: '22071A0502', fullName: 'Careful Person', document: idPhoto() };

    const bad = await rejection(api.verification.submitApplication({ ...base, fullName: '', dateOfBirth: '2004-02-31' }));
    expect(isApiError(bad, 'validation')).toBe(true);
    expect(Object.keys((bad as { fieldErrors?: Record<string, string> }).fieldErrors ?? {})).toEqual(expect.arrayContaining(['fullName', 'dateOfBirth']));

    expect(isApiError(await rejection(api.verification.submitApplication({ ...base, document: idPhoto(2048, 'application/pdf') })), 'validation')).toBe(true);
    expect(isApiError(await rejection(api.verification.submitApplication({ ...base, document: idPhoto(0) })), 'validation')).toBe(true);
    expect(isApiError(await rejection(api.verification.submitApplication({ ...base, document: idPhoto(2 * 1024 * 1024 + 1) })), 'validation')).toBe(true);
    expect((await api.verification.getMine()).applicationRef).toBeNull();
  });

  it('refuses anonymous visitors and members who are already verified', async () => {
    expect(isApiError(await rejection(api.verification.submitApplication({ studentIdRef: '22071A0503', fullName: 'Nobody Here', document: idPhoto() })), 'unauthenticated')).toBe(true);
    await signUp('Already Verified', 'already@example.com');
    await api.verification.demoVerify();
    expect(isApiError(await rejection(api.verification.submitApplication({ studentIdRef: '22071A0504', fullName: 'Already Verified', document: idPhoto() })), 'conflict')).toBe(true);
  });

  it('limits how many applications one member can send in an hour', async () => {
    await signUp('Spammy Person', 'spammy@example.com');
    const send = () => api.verification.submitApplication({ studentIdRef: '22071A0505', fullName: 'Spammy Person', document: idPhoto() });
    for (let i = 0; i < 5; i += 1) await send();
    expect(isApiError(await rejection(send()), 'rate_limited')).toBe(true);
  });

  it('keeps the same Application ID when someone applies again', async () => {
    const { application } = await applyAs('Repeat Applicant', 'repeat@example.com');
    const again = await api.verification.submitApplication({ studentIdRef: '22071A0506', fullName: 'Repeat Applicant', document: idPhoto() });
    expect(again.applicationRef).toBe(application.applicationRef);
  });
});

describe('tracking without an account', () => {
  it('finds an application by e-mail or by phone number', async () => {
    const { application } = await applyAs('Public Tracker', 'tracker@example.com');
    await api.auth.signOut();
    const ref = application.applicationRef!;

    const byEmail = await api.verification.track({ ref: ref.toLowerCase(), contact: 'TRACKER@example.com' });
    expect(byEmail).toMatchObject({ applicationRef: ref, stage: 'submitted', canReupload: false });
    const byPhone = await api.verification.track({ ref, contact: '+91 98765 43210' });
    expect(byPhone.stage).toBe('submitted');
    // Nothing about the member beyond the status of their own application is returned.
    expect(JSON.stringify(byEmail)).not.toMatch(/tracker@example|9876543210|Public Tracker/);
  });

  it('gives one answer for an unknown ID and a wrong contact, and rate limits guessing', async () => {
    const { application } = await applyAs('Guarded Person', 'guarded@example.com');
    await api.auth.signOut();
    const wrongContact = await rejection(api.verification.track({ ref: application.applicationRef!, contact: 'someone.else@example.com' }));
    const unknownId = await rejection(api.verification.track({ ref: 'SR-ZZZZZZZZ', contact: 'guarded@example.com' }));
    expect(isApiError(wrongContact, 'not_found')).toBe(true);
    expect((wrongContact as Error).message).toBe((unknownId as Error).message);

    expect(isApiError(await rejection(api.verification.track({ ref: 'nonsense', contact: 'guarded@example.com' })), 'validation')).toBe(true);
    for (let i = 0; i < 8; i += 1) await rejection(api.verification.track({ ref: 'SR-ZZZZZZZZ', contact: 'guarded@example.com' }));
    expect(isApiError(await rejection(api.verification.track({ ref: application.applicationRef!, contact: 'guarded@example.com' })), 'rate_limited')).toBe(true);
  });
});

describe('the review workflow', () => {
  it('walks an application through review, rejection, re-upload and approval', async () => {
    const { application, userId } = await applyAs('Full Journey', 'journey@example.com');
    const ref = application.applicationRef!;
    await api.auth.signOut();

    await api.demo!.signInAs('admin');
    const queue = await api.admin.listApplications({ page: 1, pageSize: 20, stage: 'submitted' });
    expect(queue.items.map((row) => row.applicationRef)).toContain(ref);

    // Opening it starts the review — once, however many times it is opened.
    await api.admin.startReview(userId);
    await api.admin.startReview(userId);
    expect((await api.admin.getApplicationAudit(userId)).filter((entry) => entry.action === 'verification.review_started')).toHaveLength(1);
    expect((await api.admin.listApplications({ page: 1, pageSize: 20, stage: 'under_review' })).items.map((row) => row.applicationRef)).toContain(ref);

    expect(isApiError(await rejection(api.admin.reviewApplication(userId, { decision: 'reject' })), 'validation')).toBe(true);
    expect(isApiError(await rejection(api.admin.reviewApplication(userId, { decision: 'reject', reasonCode: 'other' })), 'validation')).toBe(true);
    const rejected = await api.admin.reviewApplication(userId, { decision: 'reject', reasonCode: 'document_unreadable', note: 'The photo is cropped.' });
    expect(rejected.status).toBe('rejected');
    expect(rejected.rejectionCode).toBe('document_unreadable');
    expect(rejected.rejectionReason).toContain('The photo is cropped.');
    await api.auth.signOut();

    // The applicant tracks it as "action required" and is pointed straight at the re-upload page.
    expect(await api.verification.track({ ref, contact: 'journey@example.com' })).toMatchObject({ stage: 'action_required', canReupload: true, rejectionCode: 'document_unreadable' });
    await api.auth.signIn('journey@example.com', 'Passw0rdSecure');
    const notes = await api.notifications.list({ page: 1, pageSize: 10 });
    const actionRequired = notes.items.find((n) => n.title === 'Action required on your application');
    expect(actionRequired?.data).toMatchObject({ applicationRef: ref, reasonCode: 'document_unreadable', reupload: true });

    const resubmitted = await api.verification.reuploadDocument(idPhoto());
    expect(resubmitted.status).toBe('pending');
    expect(resubmitted.rejectionReason).toBeNull();
    expect(resubmitted.applicationRef).toBe(ref);
    // Nothing is left to re-upload once it is back in the queue.
    expect(isApiError(await rejection(api.verification.reuploadDocument(idPhoto())), 'validation')).toBe(true);
    await api.auth.signOut();

    await api.demo!.signInAs('admin');
    await api.admin.reviewApplication(userId, { decision: 'approve' });
    await api.auth.signOut();
    expect((await api.verification.track({ ref, contact: 'journey@example.com' })).stage).toBe('approved');
    await api.auth.signIn('journey@example.com', 'Passw0rdSecure');
    expect((await api.profiles.getMe()).verificationStatus).toBe('verified');

    await api.auth.signOut();
    await api.demo!.signInAs('admin');
    const actions = (await api.admin.getApplicationAudit(userId)).map((entry) => entry.action);
    expect(actions).toEqual(expect.arrayContaining(['verification.submitted', 'verification.review_started', 'verification.rejected', 'verification.reuploaded', 'verification.approved']));
  });

  it('decides many applications at once and reports the ones it could not process', async () => {
    const first = await applyAs('Batch One', 'batch1@example.com', '22071A0601');
    await api.auth.signOut();
    const second = await applyAs('Batch Two', 'batch2@example.com', '22071A0602');
    await api.auth.signOut();
    await api.demo!.signInAs('admin');

    const result = await api.admin.bulkReview([first.userId, second.userId, 'no-such-user'], { decision: 'approve' });
    expect(result.processed).toBe(2);
    expect(result.failed).toHaveLength(1);
    expect(result.failed[0]!.userId).toBe('no-such-user');
    expect((await api.admin.listApplications({ page: 1, pageSize: 20, stage: 'approved' })).items.map((row) => row.userId)).toEqual(expect.arrayContaining([first.userId, second.userId]));

    expect(isApiError(await rejection(api.admin.bulkReview([], { decision: 'approve' })), 'validation')).toBe(true);
    expect(isApiError(await rejection(api.admin.bulkReview(Array.from({ length: 101 }, (_, i) => `u${i}`), { decision: 'approve' })), 'validation')).toBe(true);
    expect(isApiError(await rejection(api.admin.bulkReview([first.userId], { decision: 'reject' })), 'validation')).toBe(true);

    const rejected = await api.admin.bulkReview([first.userId], { decision: 'reject', reasonCode: 'expired_id' });
    expect(rejected.processed).toBe(1);
    const row = (await api.admin.listApplications({ page: 1, pageSize: 20, stage: 'action_required' })).items.find((r) => r.userId === first.userId);
    expect(row?.rejectionCode).toBe('expired_id');
  });

  it('tags applications, caps tags per application and filters the queue by tag', async () => {
    const { userId } = await applyAs('Tagged Person', 'tagged@example.com');
    await api.auth.signOut();
    await api.demo!.signInAs('admin');

    expect(await api.admin.tagApplications([userId], 'Priority')).toBe(1);
    expect(await api.admin.tagApplications([userId], 'priority')).toBe(0); // already there
    expect((await api.admin.listApplications({ page: 1, pageSize: 20, tag: 'priority' })).items.map((row) => row.userId)).toEqual([userId]);
    expect(isApiError(await rejection(api.admin.tagApplications([userId], '<b>')), 'validation')).toBe(true);

    for (const tag of ['batch a', 'batch b', 'batch c', 'batch d']) await api.admin.tagApplications([userId], tag);
    expect(await api.admin.tagApplications([userId], 'one too many')).toBe(0);
    expect((await api.admin.listApplications({ page: 1, pageSize: 20, tag: 'priority' })).items[0]!.tags).toHaveLength(5);

    expect(await api.admin.tagApplications([userId], 'priority', true)).toBe(1);
    expect((await api.admin.listApplications({ page: 1, pageSize: 20, tag: 'priority' })).items).toHaveLength(0);
  });

  it('filters and searches the queue', async () => {
    const { application, userId } = await applyAs('Searchable Student', 'searchable@example.com', '22071A0777');
    await api.auth.signOut();
    await api.demo!.signInAs('admin');
    const search = (query: string) => api.admin.listApplications({ page: 1, pageSize: 20, query });
    expect((await search('22071A0777')).items.map((row) => row.userId)).toEqual([userId]);
    expect((await search(application.applicationRef!.toLowerCase())).items).toHaveLength(1);
    expect((await search('searchable student')).items).toHaveLength(1);
    expect((await search('nobody-matches-this')).items).toHaveLength(0);

    const today = toLocalDateString(now());
    expect((await api.admin.listApplications({ page: 1, pageSize: 20, from: today, to: today })).items.map((row) => row.userId)).toContain(userId);
    expect((await api.admin.listApplications({ page: 1, pageSize: 20, to: toLocalDateString(addDays(now(), -2)) })).items.map((row) => row.userId)).not.toContain(userId);
    expect((await api.admin.listApplications({ page: 1, pageSize: 20, role: 'faculty' })).items.map((row) => row.userId)).not.toContain(userId);
  });

  it('serves a short-lived document link and queue statistics to administrators only', async () => {
    const { userId } = await applyAs('Stats Person', 'stats@example.com');
    await api.auth.signOut();
    await api.demo!.signInAs('admin');

    const link = await api.admin.getApplicationDocument(userId);
    expect(link?.url).toMatch(/^data:image\/svg\+xml/);
    expect(new Date(link!.expiresAt).getTime() - now().getTime()).toBeLessThanOrEqual(15 * 60 * 1000);
    expect(await api.admin.getApplicationDocument('no-document-here')).toBeNull();

    await api.admin.reviewApplication(userId, { decision: 'approve' });
    const stats = await api.admin.getApplicationStats();
    expect(stats.total).toBeGreaterThanOrEqual(2); // the seeded applicant plus this one
    expect(stats.approved).toBeGreaterThanOrEqual(1);
    expect(stats.approvalRate).not.toBeNull();
    expect(stats.trend).toHaveLength(30);
    expect(stats.trend.at(-1)!.submitted).toBeGreaterThanOrEqual(1);

    await api.auth.signOut();
    await api.demo!.signInAs('passenger');
    const calls: Array<Promise<unknown>> = [
      api.admin.listApplications({ page: 1, pageSize: 5 }),
      api.admin.startReview(userId),
      api.admin.reviewApplication(userId, { decision: 'approve' }),
      api.admin.bulkReview([userId], { decision: 'approve' }),
      api.admin.tagApplications([userId], 'sneaky'),
      api.admin.getApplicationDocument(userId),
      api.admin.getApplicationAudit(userId),
      api.admin.getApplicationStats(),
    ];
    for (const call of calls) expect(isApiError(await rejection(call), 'forbidden')).toBe(true);
  });
});
