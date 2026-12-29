import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '@/App';
import { AppProviders, createQueryClient } from '@/app/providers';
import { MemoryStorage } from '@/services/local/db';
import { createLocalApi, type LocalSmartRideApi } from '@/services/local';

/**
 * End-to-end UI flows against the real demo backend (no mocks): what a person would click through.
 * Any React warning about keys or render loops fails the test.
 */

const FATAL_WARNINGS = /same key|Each child in a list|Maximum update depth|Cannot update a component|Can't perform a React state update/;
let errors: string[] = [];
let api: LocalSmartRideApi | undefined;

/**
 * Optional: run the whole suite as if it were another time of day (`VITE_TEST_NOW=2026-10-05T07:30:00 npm test`).
 * The demo data and the default search are relative to "now", so this proves nothing depends on when the
 * suite happens to run. Only `Date` is faked; timers stay real.
 */
const PINNED_NOW = (import.meta.env as Record<string, string | undefined>).VITE_TEST_NOW;

beforeEach(() => {
  if (PINNED_NOW) {
    vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
    vi.setSystemTime(new Date(PINNED_NOW));
  }
  errors = [];
  vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    errors.push(args.map(String).join(' '));
  });
});

afterEach(() => {
  if (PINNED_NOW) vi.useRealTimers();
  api?.dispose();
  api = undefined;
  vi.restoreAllMocks();
  expect(errors.filter((message) => FATAL_WARNINGS.test(message))).toEqual([]);
});

function newBackend(): LocalSmartRideApi {
  return createLocalApi({ storage: new MemoryStorage(), sessionStorage: new MemoryStorage(), startScheduler: false, latencyMs: 0 });
}

async function renderApp(
  route: string,
  options: { persona?: 'passenger' | 'driver' | 'admin' | 'newcomer' | 'faculty'; backend?: LocalSmartRideApi } = {},
) {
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

// Generous on purpose: lazy pages (the admin charts especially) import heavy libraries, and the suite runs
// alongside database tests that keep every core busy. A page that is actually broken still fails.
const wait = { timeout: 15_000 };

describe('public landing page', () => {
  it('shows the hero, both calls to action and the AJ & Co attribution', async () => {
    await renderApp('/');
    expect(await screen.findByRole('heading', { level: 1, name: /your campus\.\s*your route\.\s*your ride\./i })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /find a ride/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: /offer a ride/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Powered By').length).toBeGreaterThan(0);
    expect(screen.getAllByText('AJ & Co').length).toBeGreaterThan(0);
    // No invented numbers or testimonials: the impact section explains the method instead.
    expect(screen.getAllByText(/how impact is counted/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/demo statistics/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/placeholder feedback/i)).not.toBeInTheDocument();
  });

  it('sends visitors who are not signed in to log in before using the app', async () => {
    await renderApp('/find-ride');
    expect(await screen.findByRole('heading', { name: /welcome back/i }, wait)).toBeInTheDocument();
  });
});

describe('sign up and campus verification', () => {
  it('detects a campus email, creates the account and verifies it with the emailed code', async () => {
    const { user } = await renderApp('/signup');
    await user.type(await screen.findByLabelText('Full name'), 'Test Student');
    await user.type(screen.getByLabelText('Email'), 'test.student@vnrvjiet.in');
    expect(await screen.findByText(/campus email detected/i)).toBeInTheDocument();
    await user.type(screen.getByLabelText('Phone number'), '9812345678');
    await user.type(screen.getByLabelText('Password'), 'GoodPass2026');
    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(await screen.findByRole('heading', { name: /verify your campus account/i }, wait)).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: /email me a code/i }));
    const codeElement = await waitFor(() => {
      const el = document.querySelector('strong.font-mono');
      if (!el) throw new Error('code not shown yet');
      return el;
    }, wait);
    expect(codeElement.textContent).toMatch(/^\d{6}$/);
    expect(screen.getByText(/no email is actually sent/i)).toBeInTheDocument();

    await user.type(screen.getByLabelText('6-digit code'), codeElement.textContent!);
    await user.click(screen.getByRole('button', { name: /verify email/i }));
    expect(await screen.findByText(/you’re a verified campus member/i, undefined, wait)).toBeInTheDocument();
  });

  it('warns about non-campus emails instead of treating them as verified', async () => {
    const { user } = await renderApp('/signup');
    await user.type(await screen.findByLabelText('Email'), 'someone@gmail.com');
    expect(await screen.findByText(/isn.t a campus email address/i)).toBeInTheDocument();
    expect(screen.queryByText(/campus email detected/i)).not.toBeInTheDocument();
  });

  it('validates the form before submitting', async () => {
    const { user } = await renderApp('/signup');
    await user.click(await screen.findByRole('button', { name: /create account/i }));
    expect(await screen.findByText(/enter your full name/i)).toBeInTheDocument();
    expect(screen.getByText(/valid email address/i)).toBeInTheDocument();
    expect(screen.getByText(/valid 10-digit indian mobile number/i)).toBeInTheDocument();
  });

  it('keeps unverified members out of ride features', async () => {
    await renderApp('/find-ride', { persona: 'newcomer' });
    expect(await screen.findByRole('heading', { name: /verify your campus account first/i }, wait)).toBeInTheDocument();
  });
});

describe('log in', () => {
  it('lists the demo accounts and signs in as one', async () => {
    const { user } = await renderApp('/login');
    expect(await screen.findByText(/try a demo account/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /ananya reddy/i }));
    expect(await screen.findByRole('heading', { name: /good (morning|afternoon|evening)|hello/i }, wait)).toBeInTheDocument();
    expect(screen.getAllByText('Ananya Reddy').length).toBeGreaterThan(0);
  });

  it('shows a single safe error for bad credentials', async () => {
    const { user } = await renderApp('/login');
    await user.type(await screen.findByLabelText('Email'), 'nobody@example.com');
    await user.type(screen.getByLabelText('Password'), 'WrongPass123');
    await user.click(screen.getByRole('button', { name: /^log in$/i }));
    expect(await screen.findByText(/incorrect email or password/i)).toBeInTheDocument();
  });
});

describe('passenger journey', () => {
  it('finds smart matches with explanations, requests a seat, and sees it confirmed', async () => {
    const { user } = await renderApp('/find-ride?from=nallagandla&to=campus', { persona: 'passenger' });

    expect(await screen.findByRole('heading', { name: /smart match/i }, wait)).toBeInTheDocument();
    const scores = await screen.findAllByRole('img', { name: /% match/i });
    expect(scores.length).toBeGreaterThan(0);
    expect(screen.getAllByText(/recommended because/i).length).toBeGreaterThan(0);

    await user.click(screen.getAllByRole('link', { name: /view ride/i })[0]!);
    expect(await screen.findByText(/why this ride fits your search/i, undefined, wait)).toBeInTheDocument();
    expect(screen.getByText(/route similarity/i)).toBeInTheDocument();
    expect(screen.getByText(/pickup proximity/i)).toBeInTheDocument();
    expect(screen.getByText(/time compatibility/i)).toBeInTheDocument();
    expect(screen.queryByText(/price compatibility/i)).not.toBeInTheDocument();

    await user.click(await screen.findByRole('button', { name: /request to join|join ride/i }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /send request|confirm seat/i }));
    expect(await screen.findByText(/request sent|you’re confirmed/i, undefined, wait)).toBeInTheDocument();
  });

  it('explains an empty search and offers ways forward', async () => {
    // Every morning ride runs towards campus, so heading away from it at that hour has no match.
    await renderApp('/find-ride?from=campus&to=gachibowli', { persona: 'passenger' });
    expect(await screen.findByText(/couldn’t find a close match yet/i, undefined, wait)).toBeInTheDocument();
    expect(screen.getByText(/offer this route yourself/i)).toBeInTheDocument();
  });

  it('rates a finished ride exactly once', async () => {
    const { user, api: backend } = await renderApp('/dashboard', { persona: 'passenger' });
    expect(await screen.findByText(/how were your recent rides/i, undefined, wait)).toBeInTheDocument();
    // The dashboard lists at most three pending ratings, so count in the backend, not on screen.
    const pendingBefore = (await backend.ratings.pending()).length;
    await user.click(screen.getAllByRole('button', { name: /^rate$/i })[0]!);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: /submit rating/i })).toBeDisabled();
    await user.click(within(dialog).getByRole('radio', { name: /5 stars/i }));
    await user.click(within(dialog).getByRole('button', { name: /submit rating/i }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument(), wait);
    await waitFor(async () => {
      expect((await backend.ratings.pending()).length).toBe(pendingBefore - 1);
    }, wait);
  });

  it('shows the live ride with the safety tools and an honest emergency dialog', async () => {
    const backend = newBackend();
    await backend.demo!.signInAs('passenger');
    const rideId = await backend.demo!.startLiveDemoRide();
    const { user } = await renderApp(`/rides/${rideId}/live`, { backend });

    expect(await screen.findByRole('heading', { name: /your driver is on the way/i }, wait)).toBeInTheDocument();
    expect(await screen.findByText(/simulated live location/i, undefined, wait)).toBeInTheDocument();
    expect(screen.getByText(/distance remaining/i)).toBeInTheDocument();
    expect(screen.getByRole('list', { name: /ride progress/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /share status/i }));
    expect(await screen.findByTestId('share-text')).toHaveTextContent(/riding with/i);
    await user.keyboard('{Escape}');

    await user.click(await screen.findByRole('button', { name: /^emergency$/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/cannot contact emergency services for you/i)).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: /call 112/i })).toHaveAttribute('href', 'tel:112');
    expect(within(dialog).getByRole('link', { name: /set up an emergency contact/i })).toBeInTheDocument();
  });
});

describe('driver journey', () => {
  it('walks the seven-step offer wizard and publishes a ride', async () => {
    const { user } = await renderApp('/offer-ride', { persona: 'driver' });
    expect(await screen.findByRole('heading', { name: /where are you driving/i }, wait)).toBeInTheDocument();
    // Home (Nallagandla) is pre-filled from the saved place.
    await waitFor(() => expect(screen.getByLabelText('Starting point')).toHaveValue('Nallagandla'), wait);
    expect(screen.getByLabelText('Destination')).toHaveValue('VNRVJIET');
    await waitFor(() => expect(screen.getByText(/km · about \d+ min/i)).toBeInTheDocument(), wait);
    await user.click(screen.getByRole('button', { name: /continue/i }));

    expect(await screen.findByRole('heading', { name: /when do you leave/i })).toBeInTheDocument();
    fireEvent.change(await screen.findByLabelText('Departure time'), { target: { value: '11:00' } });
    await user.click(screen.getByRole('radio', { name: /every weekday/i }));
    expect(await screen.findByText(/rides will be published/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /continue/i }));

    expect(await screen.findByRole('heading', { name: /what are you driving/i })).toBeInTheDocument();
    await screen.findByLabelText('Describe your vehicle');
    // Validation: a vehicle description is required.
    await user.click(screen.getByRole('button', { name: /continue/i }));
    expect(await screen.findByText(/describe your vehicle, e.g./i)).toBeInTheDocument();
    await user.type(screen.getByLabelText('Describe your vehicle'), 'White Test Car');
    await user.click(screen.getByRole('button', { name: /continue/i }));

    // Rides are free: there is no contribution step, so the rules come straight after the vehicle.
    expect(await screen.findByRole('heading', { name: /set the ride rules/i })).toBeInTheDocument();
    expect(screen.queryByText(/contribution|per seat|₹/i)).not.toBeInTheDocument();
    await screen.findByLabelText(/note for passengers/i);
    await user.click(screen.getByRole('button', { name: /continue/i }));

    expect(await screen.findByRole('heading', { name: /preview your ride/i })).toBeInTheDocument();
    expect(await screen.findByText(/how passengers will see your ride/i, undefined, wait)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /looks good/i }));

    expect(await screen.findByRole('heading', { name: /ready to publish/i })).toBeInTheDocument();
    const publish = await screen.findByRole('button', { name: /publish ride/i });
    expect(publish).toBeDisabled();
    await user.click(await screen.findByRole('checkbox', { name: /agree to the ride commitments/i }));
    await user.click(publish);
    expect(await screen.findByRole('heading', { name: /rides are live|your ride is live/i }, wait)).toBeInTheDocument();
  });

  it('shows pending passenger requests and lets the driver accept one', async () => {
    const { user } = await renderApp('/my-rides', { persona: 'driver' });
    expect(await screen.findByText(/passenger requests/i, undefined, wait)).toBeInTheDocument();
    const accept = screen.getAllByRole('button', { name: /^accept$/i });
    expect(accept.length).toBe(2);
    await user.click(accept[0]!);
    await waitFor(() => expect(screen.getAllByRole('button', { name: /^accept$/i }).length).toBe(1), wait);
  });
});

describe('messages and notifications', () => {
  it('opens a conversation, sends a quick reply and shows read state', async () => {
    const { user } = await renderApp('/messages', { persona: 'passenger' });
    await user.click(await screen.findByRole('link', { name: /aryan jadhav/i }, wait));
    expect(await screen.findByRole('log', { name: /conversation/i }, wait)).toBeInTheDocument();
    expect(await within(screen.getByRole('log')).findByText(/running 5 minutes late tomorrow/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /i’m near the main gate/i }));
    await waitFor(() => expect(within(screen.getByRole('log')).getByText(/i’m near the main gate/i)).toBeInTheDocument(), wait);
    await user.type(screen.getByLabelText('Message'), 'See you at 7:35{enter}');
    await waitFor(() => expect(within(screen.getByRole('log')).getByText('See you at 7:35')).toBeInTheDocument(), wait);
    expect(within(screen.getByRole('log')).getAllByText(/sent|seen/i).length).toBeGreaterThan(0);
  });

  it('lists notifications and marks everything read', async () => {
    const { user } = await renderApp('/notifications', { persona: 'passenger' });
    expect(await screen.findByText(/ride confirmed/i, undefined, wait)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /mark all as read/i }));
    await user.click(screen.getByRole('radio', { name: /unread/i }));
    expect(await screen.findByText(/you’re all caught up/i, undefined, wait)).toBeInTheDocument();
  });
});

describe('administration', () => {
  it('shows the admin dashboard metrics to administrators', async () => {
    await renderApp('/admin', { persona: 'admin' });
    expect(await screen.findByText(/verified users/i, undefined, wait)).toBeInTheDocument();
    expect(screen.getByText(/active rides/i)).toBeInTheDocument();
    expect(screen.getByText(/completed rides/i)).toBeInTheDocument();
    expect(screen.getByText(/reported incidents/i)).toBeInTheDocument();
  });

  it('lets an administrator verify a pending member', async () => {
    const { user } = await renderApp('/admin/users?verification=pending', { persona: 'admin' });
    await user.click(await screen.findByRole('button', { name: /fatima sheikh/i }, wait));
    await user.click(await screen.findByRole('button', { name: /^verify$/i }, wait));
    await waitFor(() => expect(screen.getAllByText(/^verified$/i).length).toBeGreaterThan(0), wait);
  });

  it('lists rides and reports for review', async () => {
    const { user } = await renderApp('/admin/reports', { persona: 'admin' });
    expect(await screen.findAllByRole('article', undefined, wait).catch(() => screen.findAllByLabelText(/report$/i, undefined, wait))).not.toHaveLength(0);
    await user.click(screen.getAllByRole('button', { name: /^resolve$/i })[0]!);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: /mark resolved/i })).toBeDisabled();
    await user.type(within(dialog).getByLabelText('Resolution note'), 'Spoke with both riders.');
    await user.click(within(dialog).getByRole('button', { name: /mark resolved/i }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument(), wait);
  });

  it('keeps students out of the admin area', async () => {
    await renderApp('/admin', { persona: 'passenger' });
    expect(await screen.findByRole('heading', { name: /administrators only/i }, wait)).toBeInTheDocument();
  });
});

describe('profile and settings', () => {
  it('shows the profile with verification, rating, stats and preferences', async () => {
    await renderApp('/profile', { persona: 'driver' });
    expect(await screen.findByRole('heading', { name: 'Aryan Jadhav' }, wait)).toBeInTheDocument();
    expect(screen.getAllByText(/verified/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/completed rides/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/travel preferences/i)).toBeInTheDocument();
  });

  it('saves an emergency contact from settings', async () => {
    const { user } = await renderApp('/settings', { persona: 'passenger' });
    await user.click(await screen.findByRole('button', { name: /add emergency contact/i }, wait));
    await user.type(screen.getByLabelText('Name'), 'Test Parent');
    await user.type(screen.getByLabelText('Relationship'), 'Parent');
    await user.type(screen.getByLabelText('Mobile number'), '9123456789');
    await user.click(screen.getByRole('button', { name: /save contact/i }));
    expect(await screen.findByText('Test Parent', undefined, wait)).toBeInTheDocument();
    expect(screen.getByText(/primary/i)).toBeInTheDocument();
  });
});

describe('public information pages', () => {
  it.each([
    ['/how-it-works', /four steps/i],
    ['/safety', /safe rides start/i],
    ['/about', /mobility platform for one community/i],
    ['/routes', /corridors people already travel/i],
  ])('renders %s', async (route, heading) => {
    await renderApp(route);
    expect(await screen.findByRole('heading', { name: heading }, wait)).toBeInTheDocument();
  });

  it('lists seeded corridors on the routes page', async () => {
    await renderApp('/routes');
    expect(await screen.findAllByText(/Nallagandla/, undefined, wait)).not.toHaveLength(0);
    expect(screen.getAllByText(/suggested route/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/demo corridor/i)).not.toBeInTheDocument();
  });

  it('falls back to a friendly not-found page', async () => {
    await renderApp('/definitely-not-a-page');
    expect(await screen.findByRole('heading', { name: /couldn’t find that page/i }, wait)).toBeInTheDocument();
  });
});
