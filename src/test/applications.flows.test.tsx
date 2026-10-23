import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '@/App';
import { AppProviders, createQueryClient } from '@/app/providers';
import { MemoryStorage } from '@/services/local/db';
import { createLocalApi, type LocalSmartRideApi } from '@/services/local';

// jsdom has no canvas, so the real image compressor cannot run; everything else is the real app and backend.
vi.mock('@/utils/compress', () => ({ compressDocumentPhoto: async (file: File) => file }));

// Text recognition downloads an engine and language data; tests decide what "the photo said" instead.
type IdText = { fullName: string | null; idNumber: string | null; dateOfBirth: string | null };
const nothingRead: IdText = { fullName: null, idNumber: null, dateOfBirth: null };
const recognition = vi.hoisted(() => ({ result: { fullName: null, idNumber: null, dateOfBirth: null } as IdText }));
vi.mock('@/lib/ocr/recognize', () => ({ extractIdFields: async () => recognition.result }));

let api: LocalSmartRideApi | undefined;

beforeEach(() => {
  recognition.result = nothingRead;
  window.localStorage.clear();
  // The photo preview needs object URLs, which jsdom does not provide.
  URL.createObjectURL = () => 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
  URL.revokeObjectURL = () => undefined;
});

afterEach(() => {
  api?.dispose();
  api = undefined;
});

const wait = { timeout: 15_000 };

function newBackend() {
  return createLocalApi({ storage: new MemoryStorage(), sessionStorage: new MemoryStorage(), startScheduler: false, latencyMs: 0 });
}

async function renderApp(route: string, options: { persona?: 'admin' | 'passenger'; backend?: LocalSmartRideApi } = {}) {
  api = options.backend ?? newBackend();
  if (options.persona) await api.demo!.signInAs(options.persona);
  const user = userEvent.setup();
  const utils = render(
    <AppProviders api={api} queryClient={createQueryClient()}>
      <MemoryRouter initialEntries={[route]}>
        <AppRoutes />
      </MemoryRouter>
    </AppProviders>,
  );
  return { api, user, ...utils };
}

const photo = () => new File([new Uint8Array(2048)], 'id-card.jpg', { type: 'image/jpeg' });

async function signUpOutsider(backend: LocalSmartRideApi, name = 'Meera Nair', email = 'meera@example.com') {
  await backend.auth.signUp({ fullName: name, email, password: 'Passw0rdSecure', role: 'student', phone: '9876543210' });
}

async function accessibilityViolations(container: HTMLElement) {
  // Colour contrast needs real layout; jsdom cannot measure it, so it is checked on the tokens instead.
  const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } });
  return results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(' | ')}`);
}

describe('the ID-review wizard', () => {
  it('takes a member from their details to a tracked application', async () => {
    const backend = newBackend();
    await signUpOutsider(backend);
    const { user } = await renderApp('/verify', { backend });

    // Step 1 — details. Nothing is accepted until they are valid.
    expect(await screen.findByRole('heading', { name: /verify with your id/i }, wait)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^next/i }));
    // The name from the account is pre-filled; the ID is the missing piece.
    expect(screen.getByLabelText(/full name \(as on your id\)/i)).toHaveValue('Meera Nair');
    expect((await screen.findAllByText(/enter your roll number or employee id/i)).length).toBeGreaterThan(0);

    await user.clear(screen.getByLabelText(/full name \(as on your id\)/i));
    await user.type(screen.getByLabelText(/full name \(as on your id\)/i), 'Meera Nair');
    await user.type(screen.getByLabelText(/roll number/i), '22071A0588');
    await user.type(screen.getByLabelText(/date of birth/i), '2004-05-17');
    await user.click(screen.getByRole('button', { name: /^next/i }));

    // Step 2 — the photo. It is required to go on.
    await user.click(await screen.findByRole('button', { name: /^next/i }));
    expect(await screen.findByText(/add a photo of your id to continue/i)).toBeInTheDocument();
    await user.upload(document.querySelector<HTMLInputElement>('input[type="file"]')!, photo());
    expect(await screen.findByText(/photo ready/i, undefined, wait)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^next/i }));

    // Step 3 — review, confirm, submit.
    const submit = await screen.findByRole('button', { name: /submit application/i });
    expect(submit).toBeDisabled();
    expect(screen.getByText('22071A0588')).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: /i confirm these details match my id/i }));
    expect(submit).toBeEnabled();
    await user.click(submit);

    // They land on the status card with an Application ID they can copy and track.
    expect(await screen.findByText(/your application is with an administrator/i, undefined, wait)).toBeInTheDocument();
    const mine = await backend.verification.getMine();
    expect(mine.applicationRef).toMatch(/^SR-[A-Z0-9]{8}$/);
    expect(screen.getByText(mine.applicationRef!)).toBeInTheDocument();
    expect(mine).toMatchObject({ applicantName: 'Meera Nair', applicantDob: '2004-05-17', hasDocument: true, status: 'pending' });
  });

  it('fills what is still empty from the photo, marks it, and only suggests changes to what was typed', async () => {
    recognition.result = { fullName: 'Meera P Nair', idNumber: '22071A0588', dateOfBirth: '2004-05-17' };
    const backend = newBackend();
    await signUpOutsider(backend);
    const { user } = await renderApp('/verify', { backend });

    const name = await screen.findByLabelText(/full name \(as on your id\)/i, undefined, wait);
    await user.clear(name);
    await user.type(name, 'Meera Nair'); // typed by the member, so the photo may suggest — not overwrite
    await user.type(screen.getByLabelText(/roll number/i), '22071A0588');
    await user.click(screen.getByRole('button', { name: /^next/i }));
    await user.upload(await waitFor(() => document.querySelector<HTMLInputElement>('input[type="file"]')!, wait), photo());

    // The date of birth was left empty, so it is filled and tagged; the typed name differs, so it is only suggested.
    expect((await screen.findAllByText(/auto-filled from document — please verify/i, undefined, wait)).length).toBeGreaterThan(0);
    expect(await screen.findByText(/the id seems to say/i)).toBeInTheDocument();
    expect(screen.getByText('Meera P Nair')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /use this/i }));
    expect(screen.queryByText(/the id seems to say/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^next/i }));
    expect(await screen.findByText('2004-05-17')).toBeInTheDocument();
    expect(screen.getByText('Meera P Nair')).toBeInTheDocument();
  });

  it('carries on normally when the photo cannot be read', async () => {
    recognition.result = nothingRead;
    const backend = newBackend();
    await signUpOutsider(backend);
    const { user } = await renderApp('/verify', { backend });
    await user.type(await screen.findByLabelText(/roll number/i, undefined, wait), '22071A0588');
    await user.click(screen.getByRole('button', { name: /^next/i }));
    await user.upload(await waitFor(() => document.querySelector<HTMLInputElement>('input[type="file"]')!, wait), photo());
    expect(await screen.findByText(/we couldn.t find any details on the photo/i, undefined, wait)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^next/i }));
    expect(await screen.findByRole('button', { name: /submit application/i })).toBeDisabled(); // still needs the confirmation
  });

  it('saves what was typed and restores it after a reload — but never the photo', async () => {
    const backend = newBackend();
    await signUpOutsider(backend);
    const first = await renderApp('/verify', { backend });
    const name = await screen.findByLabelText(/full name \(as on your id\)/i, undefined, wait);
    await first.user.clear(name);
    await first.user.type(name, 'Meera P Nair');
    await first.user.type(screen.getByLabelText(/roll number/i), '22071A0588');
    await waitFor(() => expect(Object.keys(window.localStorage).some((key) => /draft/i.test(key))).toBe(true), wait);
    first.unmount();

    await renderApp('/verify', { backend });
    expect(await screen.findByText(/we restored the details you had typed/i, undefined, wait)).toBeInTheDocument();
    expect(screen.getByLabelText(/full name \(as on your id\)/i)).toHaveValue('Meera P Nair'); // not the account's name: the draft won
    expect(screen.getByLabelText(/roll number/i)).toHaveValue('22071A0588');
    expect(JSON.stringify({ ...window.localStorage })).not.toMatch(/blob:|image\/jpeg/);
  });

  it('lets a member whose application was sent back replace only the document', async () => {
    const backend = newBackend();
    await signUpOutsider(backend);
    const application = await backend.verification.submitApplication({ studentIdRef: '22071A0588', fullName: 'Meera Nair', document: photo() });
    const userId = (await backend.profiles.getMe()).id;
    await backend.auth.signOut();
    await backend.demo!.signInAs('admin');
    await backend.admin.reviewApplication(userId, { decision: 'reject', reasonCode: 'document_unreadable' });
    await backend.auth.signOut();
    await backend.auth.signIn('meera@example.com', 'Passw0rdSecure');

    const { user } = await renderApp('/verify?reupload=1', { backend });
    expect(await screen.findByText(/we need a new document/i, undefined, wait)).toBeInTheDocument();
    expect(screen.getByText(/unreadable or blurry/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/roll number/i)).not.toBeInTheDocument(); // nothing to refill

    await user.upload(document.querySelector<HTMLInputElement>('input[type="file"]')!, photo());
    await user.click(await screen.findByRole('button', { name: /upload new document/i }, wait));
    await waitFor(async () => expect((await backend.verification.getMine()).status).toBe('pending'), wait);
    expect((await backend.verification.getMine()).applicationRef).toBe(application.applicationRef);
  });
});

describe('the public tracking page', () => {
  it('shows the stage for the right ID and contact — without signing in', async () => {
    const backend = newBackend();
    await signUpOutsider(backend);
    const application = await backend.verification.submitApplication({ studentIdRef: '22071A0588', fullName: 'Meera Nair', document: photo() });
    await backend.auth.signOut();

    const { user } = await renderApp('/track', { backend });
    await user.type(await screen.findByLabelText(/application id/i, undefined, wait), application.applicationRef!.toLowerCase());
    await user.type(screen.getByLabelText(/email or phone number/i), '98765 43210');
    await user.click(screen.getByRole('button', { name: /check status/i }));

    expect(await screen.findByRole('heading', { name: /^your application$/i, level: 2 }, wait)).toBeInTheDocument();
    expect(screen.getByText(application.applicationRef!)).toBeInTheDocument();
    expect(screen.getAllByText(/^submitted$/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/meera/i)).not.toBeInTheDocument(); // status only, never personal details
  });

  it('gives one calm answer for a wrong contact and for an unknown ID', async () => {
    const backend = newBackend();
    await signUpOutsider(backend);
    const application = await backend.verification.submitApplication({ studentIdRef: '22071A0588', fullName: 'Meera Nair', document: photo() });
    await backend.auth.signOut();

    const { user } = await renderApp(`/track?ref=${application.applicationRef}`, { backend });
    const ref = await screen.findByLabelText(/application id/i, undefined, wait);
    expect(ref).toHaveValue(application.applicationRef);

    await user.type(screen.getByLabelText(/email or phone number/i), 'stranger@example.com');
    await user.click(screen.getByRole('button', { name: /check status/i }));
    const first = (await screen.findByRole('alert', undefined, wait)).textContent;
    expect(first).toMatch(/couldn.t find an application/i);

    await user.clear(ref);
    await user.type(ref, 'SR-ZZZZZZZZ');
    await user.click(screen.getByRole('button', { name: /check status/i }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(first), wait);
  });

  it('checks the form before looking anything up', async () => {
    const { user } = await renderApp('/track');
    await user.click(await screen.findByRole('button', { name: /check status/i }, wait));
    expect(await screen.findByText(/enter your application id, like sr-abcd2345/i)).toBeInTheDocument();
    expect(screen.getByText(/enter the email or phone number you signed up with/i)).toBeInTheDocument();
  });
});

describe('the administrator queue', () => {
  it('lists applications, selects several and approves them in bulk', async () => {
    const backend = newBackend();
    await signUpOutsider(backend, 'Meera Nair', 'meera@example.com');
    await backend.verification.submitApplication({ studentIdRef: '22071A0588', fullName: 'Meera Nair', document: photo() });
    const meera = (await backend.profiles.getMe()).id;
    await backend.auth.signOut();

    const { user } = await renderApp('/admin/applications', { persona: 'admin', backend });
    const meeraBox = await screen.findByRole('checkbox', { name: /select application sr-.* from meera nair/i }, wait);
    await user.click(meeraBox);
    await user.click(screen.getByRole('checkbox', { name: /select application sr-fatima00 from fatima sheikh/i }));

    const bulk = screen.getByRole('region', { name: /bulk actions/i });
    expect(within(bulk).getByText(/2 selected/i)).toBeInTheDocument();
    await user.click(within(bulk).getByRole('button', { name: /bulk approve/i }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /^approve 2$/i }));

    await waitFor(async () => expect((await backend.admin.listApplications({ page: 1, pageSize: 20, stage: 'approved' })).items.map((row) => row.userId)).toContain(meera), wait);
    expect((await backend.admin.listApplications({ page: 1, pageSize: 20, stage: 'submitted' })).items).toHaveLength(0);
  });

  it('sends several applications back with a standard reason', async () => {
    const backend = newBackend();
    const { user } = await renderApp('/admin/applications', { persona: 'admin', backend });
    await user.click(await screen.findByRole('checkbox', { name: /select application sr-fatima00/i }, wait));
    await user.click(within(screen.getByRole('region', { name: /bulk actions/i })).getByRole('button', { name: /bulk reject/i }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/unreadable or blurry/i)).toBeInTheDocument(); // the preview of what the member will read
    await user.click(within(dialog).getByRole('button', { name: /send back/i }));

    await waitFor(async () => {
      const rows = (await backend.admin.listApplications({ page: 1, pageSize: 20, stage: 'action_required' })).items;
      expect(rows.some((row) => row.applicationRef === 'SR-FATIMA00' && row.rejectionCode === 'document_unreadable')).toBe(true);
    }, wait);
  });

  it('keeps students out', async () => {
    await renderApp('/admin/applications', { persona: 'passenger' });
    expect(await screen.findByRole('heading', { name: /administrators only/i }, wait)).toBeInTheDocument();
  });
});

describe('accessibility', () => {
  it.each([
    ['the tracking page', '/track', undefined],
    ['the sign-up page', '/signup', undefined],
    ['the application wizard', '/verify', 'outsider'],
    ['the settings page', '/settings', 'passenger'],
    ['the administrator queue', '/admin/applications', 'admin'],
  ] as const)('%s has no detectable violations', async (_name, route, who) => {
    const backend = newBackend();
    if (who === 'outsider') await signUpOutsider(backend);
    const { container } = await renderApp(route, { backend, persona: who === 'admin' || who === 'passenger' ? who : undefined });
    await screen.findAllByRole('heading', undefined, wait);
    if (who === 'admin') await screen.findByRole('checkbox', { name: /select application/i }, wait);
    expect(await accessibilityViolations(container)).toEqual([]);
  });

  it('labels every field and ties errors to their field', async () => {
    const { user, container } = await renderApp('/track');
    await user.click(await screen.findByRole('button', { name: /check status/i }, wait));
    const ref = await screen.findByLabelText(/application id/i);
    await waitFor(() => expect(ref).toHaveAttribute('aria-invalid', 'true'));
    const describedBy = ref.getAttribute('aria-describedby')!.split(' ');
    expect(describedBy.some((id) => container.ownerDocument.getElementById(id)?.textContent?.match(/enter your application id/i))).toBe(true);
  });
});
