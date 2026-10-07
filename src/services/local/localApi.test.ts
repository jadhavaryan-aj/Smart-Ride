import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { campusConfig } from '@/config/campus';
import { requireKnownPlace, toPlaceRef } from '@/config/places';
import { NO_RECURRENCE } from '@/lib/recurrence';
import { estimateTrip } from '@/lib/routing';
import { addDays, addMinutes, toLocalDateString, toLocalTimeString } from '@/lib/time';
import { isApiError } from '@/lib/errors';
import type { CreateRideInput } from '@/types/api';
import type { RideSearchQuery } from '@/types/matching';
import { MemoryStorage } from './db';
import { createLocalApi, type LocalSmartRideApi } from './index';

let api: LocalSmartRideApi;
let clockOffsetMs = 0;
const now = () => new Date(Date.now() + clockOffsetMs);

beforeEach(() => {
  clockOffsetMs = 0;
  api = createLocalApi({
    storage: new MemoryStorage(),
    sessionStorage: new MemoryStorage(),
    startScheduler: false,
    latencyMs: 0,
    clock: now,
  });
});

afterEach(() => api.dispose());

const place = (id: string) => toPlaceRef(requireKnownPlace(id));

async function rejection(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('Expected the promise to reject');
}

async function signUpVerified(name: string, email: string, role: 'student' | 'faculty' | 'staff' = 'student') {
  await api.auth.signUp({ fullName: name, email, password: 'Passw0rdSecure', role, phone: '9876543210' });
  await api.verification.demoVerify();
  return api.profiles.getMe();
}

function rideInput(overrides: Partial<CreateRideInput> = {}): CreateRideInput {
  const tomorrow = addDays(now(), 1);
  const origin = place('nallagandla');
  const destination = place('campus');
  const stops = [place('lingampally'), place('miyapur')];
  const trip = estimateTrip([origin, ...stops, destination], 'car', now());
  return {
    origin,
    destination,
    stops,
    date: toLocalDateString(tomorrow),
    time: '10:15',
    recurrence: NO_RECURRENCE,
    vehicleType: 'car',
    vehicleLabel: 'Test Hatchback',
    seatsTotal: 2,
    autoAccept: false,
    preferences: { smoking: 'not_allowed', music: 'soft', genderPolicy: 'anyone' },
    notes: '',
    distanceKm: trip.distanceKm,
    durationMin: trip.durationMin,
    ...overrides,
  };
}

function searchFor(ride: { departAt: string; arriveAt: string }, patch: Partial<RideSearchQuery> = {}): RideSearchQuery {
  const arrival = new Date(ride.arriveAt);
  const wanted = addMinutes(arrival, 15);
  return {
    from: place('nallagandla'),
    to: place('campus'),
    date: toLocalDateString(wanted),
    time: toLocalTimeString(wanted),
    timeMode: 'arrive',
    passengers: 1,
    departureWindowMin: 30,
    minSeats: 1,
    minRating: 0,
    preferences: { smoking: 'any', music: 'any', vehicle: 'any', womenOnly: false },
    ...patch,
  };
}

describe('sign up and campus verification', () => {
  it('creates a pending account and never auto-verifies — even for a campus email', async () => {
    const email = `new.student@${campusConfig.allowedEmailDomains[0]}`;
    await api.auth.signUp({ fullName: 'New Student', email, password: 'Passw0rdSecure', role: 'student', phone: '9876543210' });
    const profile = await api.profiles.getMe();
    expect(profile.verificationStatus).toBe('pending');
    const verification = await api.verification.getMine();
    expect(verification.isCampusEmail).toBe(true);
    expect(verification.method).toBe('campus_email');
    expect(verification.status).toBe('pending');
  });

  it('verifies a campus email with the emailed code, rejecting wrong codes', async () => {
    await api.auth.signUp({
      fullName: 'Code Tester',
      email: `code.tester@${campusConfig.allowedEmailDomains[0]}`,
      password: 'Passw0rdSecure',
      role: 'student',
      phone: '9876543210',
    });
    const { demoCode } = await api.verification.sendCode();
    expect(demoCode).toMatch(/^\d{6}$/);
    const wrong = demoCode === '000000' ? '111111' : '000000';
    expect(isApiError(await rejection(api.verification.confirmCode(wrong)), 'validation')).toBe(true);
    const result = await api.verification.confirmCode(demoCode!);
    expect(result.status).toBe('verified');
    expect((await api.profiles.getMe()).verificationStatus).toBe('verified');
  });

  it('keeps a non-campus email pending until an administrator approves it', async () => {
    await api.auth.signUp({ fullName: 'Outside Email', email: 'outside@example.com', password: 'Passw0rdSecure', role: 'student', phone: '9876543210' });
    expect((await api.verification.getMine()).isCampusEmail).toBe(false);
    expect(isApiError(await rejection(api.verification.sendCode()), 'validation')).toBe(true);

    const review = await api.verification.submitManualReview({ studentIdRef: '22071A0501', note: 'Can show ID card' });
    expect(review.reviewRequested).toBe(true);
    expect(review.status).toBe('pending');
    const userId = (await api.profiles.getMe()).id;

    // Unverified members cannot browse rides.
    expect(isApiError(await rejection(api.rides.search(searchFor({ departAt: now().toISOString(), arriveAt: addMinutes(now(), 600).toISOString() }))), 'forbidden')).toBe(true);

    await api.auth.signOut();
    await api.demo!.signInAs('admin');
    await api.admin.setVerification(userId, 'verified');
    await api.auth.signOut();
    await api.auth.signIn('outside@example.com', 'Passw0rdSecure');
    expect((await api.profiles.getMe()).verificationStatus).toBe('verified');
  });

  it('requires a reason when rejecting and tells the member', async () => {
    await api.auth.signUp({ fullName: 'To Reject', email: 'reject@example.com', password: 'Passw0rdSecure', role: 'student', phone: '9876543210' });
    const userId = (await api.profiles.getMe()).id;
    await api.demo!.signInAs('admin');
    expect(isApiError(await rejection(api.admin.setVerification(userId, 'rejected')), 'validation')).toBe(true);
    await api.admin.setVerification(userId, 'rejected', 'ID did not match');
    await api.auth.signOut();
    await api.auth.signIn('reject@example.com', 'Passw0rdSecure');
    const verification = await api.verification.getMine();
    expect(verification.status).toBe('rejected');
    expect(verification.rejectionReason).toBe('ID did not match');
    const notifications = await api.notifications.list({ page: 1, pageSize: 5 });
    expect(notifications.items[0]?.type).toBe('verification_update');
  });

  it('validates sign up input and prevents duplicate accounts', async () => {
    const weak = await rejection(api.auth.signUp({ fullName: 'Weak Pass', email: 'weak@example.com', password: 'short', role: 'student', phone: '9876543210' }));
    expect(isApiError(weak, 'validation')).toBe(true);
    expect((weak as { fieldErrors?: Record<string, string> }).fieldErrors?.password).toBeTruthy();

    await api.auth.signUp({ fullName: 'Dup Licate', email: 'dup@example.com', password: 'Passw0rdSecure', role: 'student', phone: '9876543210' });
    await api.auth.signOut();
    expect(isApiError(await rejection(api.auth.signUp({ fullName: 'Dup Licate', email: 'dup@example.com', password: 'Passw0rdSecure', role: 'student', phone: '9876543210' })), 'conflict')).toBe(true);
  });

  it('signs in with the right password only, with one message for every failure', async () => {
    await api.auth.signUp({ fullName: 'Login Test', email: 'login@example.com', password: 'Passw0rdSecure', role: 'student', phone: '9876543210' });
    await api.auth.signOut();
    const wrong = await rejection(api.auth.signIn('login@example.com', 'WrongPassw0rd'));
    const unknown = await rejection(api.auth.signIn('nobody@example.com', 'Passw0rdSecure'));
    expect((wrong as Error).message).toBe((unknown as Error).message);
    await api.auth.signIn('login@example.com', 'Passw0rdSecure');
    expect((await api.profiles.getMe()).email).toBe('login@example.com');
  });

  it('rate limits repeated failed logins', async () => {
    const attempts: unknown[] = [];
    for (let i = 0; i < 8; i += 1) attempts.push(await rejection(api.auth.signIn('victim@example.com', `Wrong${i}Passw0rd`)));
    expect(attempts.some((error) => isApiError(error, 'rate_limited'))).toBe(true);
  });
});

describe('the full ride workflow', () => {
  it('offer → search → match → request → accept → ride → complete → rate → impact', async () => {
    // Driver publishes a ride.
    const driver = await signUpVerified('Dev Driver', 'dev.driver@example.com');
    const [ride] = await api.rides.create(rideInput());
    expect(ride!.status).toBe('scheduled');
    expect(ride!.seatsAvailable).toBe(2);
    await api.auth.signOut();

    // Passenger searches and finds it with an explanation.
    const passenger = await signUpVerified('Pat Passenger', 'pat.passenger@example.com');
    const result = await api.rides.search(searchFor(ride!));
    const match = result.matches.find((m) => m.ride.id === ride!.id);
    expect(match).toBeDefined();
    expect(match!.score).toBeGreaterThanOrEqual(80);
    expect(match!.headline).toMatch(/^Recommended because/);
    expect(match!.breakdown.route).toBeGreaterThan(90);
    expect(match!.ride.driver.fullName).toBe(driver.fullName);

    // Request to join.
    const { request, confirmed } = await api.requests.create({
      rideId: ride!.id,
      seats: 1,
      pickup: match!.ride.origin,
      pickupKind: 'stop',
      walkDistanceM: 0,
      detourMin: 0,
      message: 'Hi! I will be at the signal.',
      matchScore: match!.score,
    });
    expect(confirmed).toBe(false);
    expect(request.status).toBe('pending');
    expect(isApiError(await rejection(api.requests.create({ rideId: ride!.id, seats: 1, pickup: match!.ride.origin, pickupKind: 'stop', walkDistanceM: 0, detourMin: 0 })), 'conflict')).toBe(true);

    // A passenger cannot respond to their own request.
    expect(isApiError(await rejection(api.requests.respond(request.id, 'accept')), 'forbidden')).toBe(true);
    await api.auth.signOut();

    // Driver sees and accepts the request; a notification was created.
    await api.auth.signIn('dev.driver@example.com', 'Passw0rdSecure');
    const incoming = await api.requests.listIncoming();
    expect(incoming).toHaveLength(1);
    expect(incoming[0]!.passenger.fullName).toBe(passenger.fullName);
    expect((await api.notifications.list({ page: 1, pageSize: 10 })).items.some((n) => n.type === 'ride_request')).toBe(true);
    await api.requests.respond(request.id, 'accept');
    let detail = await api.rides.getDetail(ride!.id);
    expect(detail.ride.seatsAvailable).toBe(1);
    expect(detail.passengers.map((p) => p.profile.fullName)).toEqual([passenger.fullName]);

    // Ride lifecycle — only the driver can move it, and only forward.
    for (const next of ['driver_arriving', 'boarding', 'started', 'in_progress', 'arriving'] as const) {
      const updated = await api.rides.advance(ride!.id, next);
      expect(updated.status).toBe(next);
    }
    expect(isApiError(await rejection(api.rides.advance(ride!.id, 'boarding')), 'validation')).toBe(true);
    await api.rides.advance(ride!.id, 'completed');
    detail = await api.rides.getDetail(ride!.id);
    expect(detail.ride.status).toBe('completed');
    expect(detail.canRate).toBe(true);

    // Driver rates the passenger.
    await api.ratings.submit({ rideId: ride!.id, rateeId: passenger.id, stars: 5, respect: 5, review: 'Great passenger' });
    await api.auth.signOut();

    // Passenger sees completed ride, rates the driver exactly once.
    await api.auth.signIn('pat.passenger@example.com', 'Passw0rdSecure');
    const pending = await api.ratings.pending();
    expect(pending.map((p) => p.ratee.id)).toEqual([driver.id]);
    await api.ratings.submit({ rideId: ride!.id, rateeId: driver.id, stars: 4, punctuality: 5, driving: 4, communication: 4, review: 'Smooth ride' });
    expect(isApiError(await rejection(api.ratings.submit({ rideId: ride!.id, rateeId: driver.id, stars: 5 })), 'conflict')).toBe(true);
    expect(await api.ratings.pending()).toHaveLength(0);

    const history = await api.rides.listMine({ tab: 'completed', page: 1, pageSize: 10 });
    expect(history.items.map((item) => item.ride.id)).toContain(ride!.id);
    expect(history.items.find((item) => item.ride.id === ride!.id)!.ratingGiven).toBe(4);

    const impact = await api.profiles.getImpact();
    expect(impact.sharedRides).toBe(1);
    expect(impact.vehiclesAvoided).toBe(1);
    expect(impact.co2AvoidedKg).toBeGreaterThan(0);
    expect(impact).not.toHaveProperty('moneySaved');

    const driverProfile = await api.profiles.getPublic(driver.id);
    expect(driverProfile.ratingAvg).toBe(4);
    expect(driverProfile.ratingCount).toBe(1);
    expect(driverProfile.ridesCompleted).toBe(1);
  });

  it('blocks people who were not on the ride from rating it', async () => {
    await signUpVerified('Real Driver', 'real.driver@example.com');
    const [ride] = await api.rides.create(rideInput());
    const driver = await api.profiles.getMe();
    await api.rides.advance(ride!.id, 'driver_arriving');
    await api.rides.advance(ride!.id, 'boarding');
    await api.rides.advance(ride!.id, 'started');
    await api.rides.advance(ride!.id, 'completed');
    await api.auth.signOut();

    await signUpVerified('Random Person', 'random@example.com');
    expect(isApiError(await rejection(api.ratings.submit({ rideId: ride!.id, rateeId: driver.id, stars: 1 })), 'forbidden')).toBe(true);
  });

  it('keeps seat counts honest and expires other requests when a ride fills up', async () => {
    await signUpVerified('Small Car', 'small.car@example.com');
    const [ride] = await api.rides.create(rideInput({ seatsTotal: 1 }));
    await api.auth.signOut();

    const people = ['one', 'two'];
    const requestIds: string[] = [];
    for (const person of people) {
      await signUpVerified(`Rider ${person}`, `rider.${person}@example.com`);
      const { request } = await api.requests.create({ rideId: ride!.id, seats: 1, pickup: place('nallagandla'), pickupKind: 'stop', walkDistanceM: 0, detourMin: 0 });
      requestIds.push(request.id);
      await api.auth.signOut();
    }

    await api.auth.signIn('small.car@example.com', 'Passw0rdSecure');
    await api.requests.respond(requestIds[0]!, 'accept');
    // The second request was expired automatically when the last seat went, so it can no longer be handled.
    expect(isApiError(await rejection(api.requests.respond(requestIds[1]!, 'accept')), 'forbidden')).toBe(true);
    const detail = await api.rides.getDetail(ride!.id);
    expect(detail.ride.seatsAvailable).toBe(0);
    expect(detail.requests).toHaveLength(0);
    await api.auth.signOut();

    await api.auth.signIn('rider.two@example.com', 'Passw0rdSecure');
    const mine = await api.rides.listMine({ tab: 'cancelled', page: 1, pageSize: 10 });
    expect(mine.items.find((item) => item.ride.id === ride!.id)?.requestStatus).toBe('expired');
    const notes = await api.notifications.list({ page: 1, pageSize: 10 });
    expect(notes.items.some((n) => n.type === 'ride_rejected')).toBe(true);
  });

  it('instant-book rides confirm the passenger immediately', async () => {
    await signUpVerified('Instant Driver', 'instant@example.com');
    const [ride] = await api.rides.create(rideInput({ autoAccept: true }));
    await api.auth.signOut();
    await signUpVerified('Quick Rider', 'quick@example.com');
    const { confirmed, request } = await api.requests.create({ rideId: ride!.id, seats: 1, pickup: place('nallagandla'), pickupKind: 'stop', walkDistanceM: 0, detourMin: 0 });
    expect(confirmed).toBe(true);
    expect(request.status).toBe('accepted');
    expect((await api.rides.getDetail(ride!.id)).myPassenger?.status).toBe('confirmed');
  });

  it('lets a passenger leave and cancels everyone when the driver cancels', async () => {
    await signUpVerified('Cancel Driver', 'cancel.driver@example.com');
    const [ride] = await api.rides.create(rideInput({ autoAccept: true }));
    await api.auth.signOut();
    await signUpVerified('Leaver', 'leaver@example.com');
    await api.requests.create({ rideId: ride!.id, seats: 1, pickup: place('nallagandla'), pickupKind: 'stop', walkDistanceM: 0, detourMin: 0 });
    await api.requests.leave(ride!.id);
    expect((await api.rides.getDetail(ride!.id)).ride.seatsAvailable).toBe(2);
    await api.requests.create({ rideId: ride!.id, seats: 1, pickup: place('nallagandla'), pickupKind: 'stop', walkDistanceM: 0, detourMin: 0 });
    await api.auth.signOut();

    await api.auth.signIn('cancel.driver@example.com', 'Passw0rdSecure');
    await api.rides.cancel(ride!.id, { reason: 'Car trouble' });
    await api.auth.signOut();

    await api.auth.signIn('leaver@example.com', 'Passw0rdSecure');
    const notes = await api.notifications.list({ page: 1, pageSize: 10 });
    expect(notes.items.some((n) => n.type === 'ride_cancelled' && n.body.includes('Car trouble'))).toBe(true);
    const cancelled = await api.rides.listMine({ tab: 'cancelled', page: 1, pageSize: 10 });
    expect(cancelled.items.map((i) => i.ride.id)).toContain(ride!.id);
  });
});

describe('recurring rides', () => {
  it('publishes an occurrence per weekday and can cancel the whole series', async () => {
    await signUpVerified('Series Driver', 'series@example.com');
    const created = await api.rides.create(
      rideInput({ time: '09:40', recurrence: { kind: 'weekdays', days: [], weeks: 2 } }),
    );
    expect(created.length).toBeGreaterThanOrEqual(9);
    expect(new Set(created.map((r) => r.seriesId)).size).toBe(1);
    expect(created.every((r) => r.seriesId !== null)).toBe(true);

    await api.rides.cancel(created[0]!.id, { scope: 'series', reason: 'Exams' });
    const upcoming = await api.rides.listMine({ tab: 'upcoming', page: 1, pageSize: 50 });
    expect(upcoming.items.filter((i) => i.ride.seriesId === created[0]!.seriesId)).toHaveLength(0);
    const cancelled = await api.rides.listMine({ tab: 'cancelled', page: 1, pageSize: 50 });
    expect(cancelled.total).toBe(created.length);
  });

  it('rejects overlapping rides by the same driver', async () => {
    await signUpVerified('Busy Driver', 'busy@example.com');
    await api.rides.create(rideInput({ time: '10:00' }));
    expect(isApiError(await rejection(api.rides.create(rideInput({ time: '10:20' }))), 'conflict')).toBe(true);
  });
});

describe('validation at the service boundary', () => {
  it('rejects invalid rides with field-level errors', async () => {
    await signUpVerified('Invalid Rides', 'invalid@example.com');
    const bad = rideInput({ seatsTotal: 9, time: '10:00' });
    const error = await rejection(api.rides.create(bad));
    expect(isApiError(error, 'validation')).toBe(true);
    expect(Object.keys((error as { fieldErrors?: Record<string, string> }).fieldErrors ?? {})).toEqual(
      expect.arrayContaining(['seatsTotal']),
    );
  });

  it('rejects rides in the past', async () => {
    await signUpVerified('Past Rides', 'past@example.com');
    const error = await rejection(api.rides.create(rideInput({ date: toLocalDateString(addDays(now(), -1)) })));
    expect(isApiError(error, 'validation')).toBe(true);
  });

  it('only lets women-only rides be offered by women', async () => {
    await signUpVerified('Mr Driver', 'mr.driver@example.com');
    const error = await rejection(api.rides.create(rideInput({ preferences: { smoking: 'not_allowed', music: 'soft', genderPolicy: 'women_only' } })));
    expect(isApiError(error, 'validation')).toBe(true);
    await api.profiles.updateMe({ gender: 'female' });
    await expect(api.rides.create(rideInput({ preferences: { smoking: 'not_allowed', music: 'soft', genderPolicy: 'women_only' } }))).resolves.toHaveLength(1);
  });
});

describe('authorisation is enforced by the backend, not the UI', () => {
  it('rejects anonymous calls', async () => {
    expect(isApiError(await rejection(api.profiles.getMe()), 'unauthenticated')).toBe(true);
    expect(isApiError(await rejection(api.rides.listMine({ tab: 'upcoming', page: 1, pageSize: 5 })), 'unauthenticated')).toBe(true);
  });

  it('keeps students out of every admin endpoint', async () => {
    await api.demo!.signInAs('passenger');
    const calls: Array<Promise<unknown>> = [
      api.admin.getAnalytics(),
      api.admin.listUsers({ page: 1, pageSize: 5 }),
      api.admin.listRides({ page: 1, pageSize: 5 }),
      api.admin.listReports({ page: 1, pageSize: 5 }),
      api.admin.setVerification('anyone', 'verified'),
      api.admin.setAccountStatus('anyone', 'suspended'),
      api.admin.resolveReport('anything', { status: 'resolved', note: 'x' }),
    ];
    for (const call of calls) expect(isApiError(await rejection(call), 'forbidden')).toBe(true);
  });

  it('prevents non-drivers from changing someone else’s ride', async () => {
    await api.demo!.signInAs('passenger');
    const upcoming = await api.rides.listMine({ tab: 'upcoming', page: 1, pageSize: 10 });
    const theirs = upcoming.items.find((i) => i.role === 'passenger')!;
    expect(isApiError(await rejection(api.rides.advance(theirs.ride.id, 'driver_arriving')), 'forbidden')).toBe(true);
    expect(isApiError(await rejection(api.rides.cancel(theirs.ride.id)), 'forbidden')).toBe(true);
  });

  it('does not let one member read another’s private chat', async () => {
    await api.demo!.signInAs('passenger');
    const threads = await api.messages.listThreads();
    expect(threads.length).toBeGreaterThan(0);
    const target = threads.find((t) => t.counterpart.fullName === 'Aryan Jadhav')!;
    await api.auth.signOut();

    await signUpVerified('Nosy Parker', 'nosy@example.com');
    expect(isApiError(await rejection(api.messages.getThread(target.rideId, target.threadUserId)), 'forbidden')).toBe(true);
    expect(isApiError(await rejection(api.messages.send(target.rideId, target.threadUserId, 'hello')), 'forbidden')).toBe(true);
  });

  it('refuses ride actions from a suspended account but still lets them sign in and see why', async () => {
    const member = await signUpVerified('Soon Suspended', 'suspended@example.com');
    await api.auth.signOut();
    await api.demo!.signInAs('admin');
    await api.admin.setAccountStatus(member.id, 'suspended', 'Test');
    await api.auth.signOut();

    await api.auth.signIn('suspended@example.com', 'Passw0rdSecure');
    expect((await api.profiles.getMe()).accountStatus).toBe('suspended');
    expect(isApiError(await rejection(api.rides.create(rideInput())), 'forbidden')).toBe(true);
    expect(isApiError(await rejection(api.rides.search(searchFor({ departAt: now().toISOString(), arriveAt: addMinutes(now(), 600).toISOString() }))), 'forbidden')).toBe(true);
    expect(isApiError(await rejection(api.reports.create({ category: 'safety', details: 'This should be refused for suspended accounts.', targetUserId: 'x' })), 'forbidden')).toBe(true);
  });

  it('cancels a suspended driver’s upcoming rides and notifies passengers', async () => {
    await api.demo!.signInAs('admin');
    const rides = await api.admin.listRides({ page: 1, pageSize: 100, status: 'scheduled' });
    const withPassengers = rides.items.find((r) => r.passengerCount > 0 && r.ride.driver.fullName !== 'Aryan Jadhav' && !r.ride.driver.fullName.startsWith('Dr.'))!;
    const driverId = withPassengers.ride.driverId;
    await api.admin.setAccountStatus(driverId, 'suspended', 'Safety review');
    const after = await api.admin.listRides({ page: 1, pageSize: 100, status: 'cancelled' });
    expect(after.items.some((r) => r.ride.id === withPassengers.ride.id)).toBe(true);
  });

  it('forbids suspending administrators or yourself', async () => {
    await api.demo!.signInAs('admin');
    const me = await api.profiles.getMe();
    expect(isApiError(await rejection(api.admin.setAccountStatus(me.id, 'suspended')), 'validation')).toBe(true);
  });
});

describe('chat', () => {
  it('delivers messages with read state and unread counts', async () => {
    await api.demo!.signInAs('driver');
    const threads = await api.messages.listThreads();
    const withAnanya = threads.find((t) => t.counterpart.fullName === 'Ananya Reddy')!;
    const unreadThread = threads.find((t) => t.unread > 0)!;
    const before = await api.messages.unreadCount();
    expect(before).toBeGreaterThan(0);
    const sent = await api.messages.send(withAnanya.rideId, withAnanya.threadUserId, '  See you at 7:35!  ');
    expect(sent.body).toBe('See you at 7:35!');
    expect(sent.readBy).toEqual([sent.senderId]);
    await api.messages.markRead(unreadThread.rideId, unreadThread.threadUserId);
    expect(await api.messages.unreadCount()).toBeLessThan(before);

    await api.demo!.signInAs('passenger');
    const detail = await api.messages.getThread(withAnanya.rideId, withAnanya.threadUserId);
    expect(detail.thread.unread).toBeGreaterThan(0);
    expect(detail.messages.at(-1)?.body).toBe('See you at 7:35!');
    await api.messages.markRead(withAnanya.rideId, withAnanya.threadUserId);
    await api.demo!.signInAs('driver');
    const seen = await api.messages.getThread(withAnanya.rideId, withAnanya.threadUserId);
    expect(seen.messages.at(-1)?.readBy).toContain(withAnanya.threadUserId);
  });

  it('strips markup and enforces length and rate limits', async () => {
    await api.demo!.signInAs('driver');
    const thread = (await api.messages.listThreads())[0]!;
    const message = await api.messages.send(thread.rideId, thread.threadUserId, '<b>bold</b> hello');
    expect(message.body).toBe('bold hello');
    expect(isApiError(await rejection(api.messages.send(thread.rideId, thread.threadUserId, 'x'.repeat(600))), 'validation')).toBe(true);
    const outcomes: unknown[] = [];
    for (let i = 0; i < 25; i += 1) outcomes.push(await api.messages.send(thread.rideId, thread.threadUserId, `spam ${i}`).catch((e: unknown) => e));
    expect(outcomes.some((o) => isApiError(o, 'rate_limited'))).toBe(true);
  });
});

describe('demo drivers and live rides', () => {
  it('a simulated driver accepts a request after a short delay and replies to chat', async () => {
    await api.demo!.signInAs('passenger');
    const result = await api.rides.search(
      searchFor({ departAt: '', arriveAt: addDays(now(), 1).toISOString() }, {
        date: toLocalDateString(addDays(now(), 1)),
        time: '09:30',
        departureWindowMin: 120,
      }),
    );
    const target = result.matches.find((m) => !['Aryan Jadhav'].includes(m.ride.driver.fullName) && m.ride.autoAccept === false);
    expect(target).toBeDefined();
    const { request } = await api.requests.create({
      rideId: target!.ride.id,
      seats: 1,
      pickup: place('nallagandla'),
      pickupKind: 'stop',
      walkDistanceM: 0,
      detourMin: 0,
    });
    expect(request.status).toBe('pending');

    api.tick();
    expect((await api.rides.getDetail(target!.ride.id)).myRequest?.status).toBe('pending');
    clockOffsetMs += 7_000;
    api.tick();
    const detail = await api.rides.getDetail(target!.ride.id);
    expect(detail.myRequest?.status).toBe('accepted');
    expect(detail.myPassenger?.status).toBe('confirmed');

    await api.messages.send(target!.ride.id, (await api.profiles.getMe()).id, 'Where should I pick you up?');
    clockOffsetMs += 6_000;
    api.tick();
    const thread = await api.messages.getThread(target!.ride.id, (await api.profiles.getMe()).id);
    const reply = thread.messages.at(-1)!;
    expect(reply.isAutoReply).toBe(true);
    expect(reply.body).toContain('look for the');
  });

  it('drives a demo ride through every state and completes it', async () => {
    await api.demo!.signInAs('passenger');
    const rideId = await api.demo!.startLiveDemoRide();
    expect((await api.rides.getDetail(rideId)).ride.status).toBe('driver_arriving');
    const seen = new Set<string>(['driver_arriving']);
    for (let i = 0; i < 400; i += 1) {
      clockOffsetMs += 2_000;
      api.tick();
      const detail = await api.rides.getDetail(rideId);
      seen.add(detail.ride.status);
      if (detail.ride.status === 'completed') break;
    }
    expect([...seen]).toEqual(
      expect.arrayContaining(['driver_arriving', 'boarding', 'started', 'in_progress', 'arriving', 'completed']),
    );
    const location = await api.live.getLocation(rideId);
    expect(location?.remainingM).toBeLessThan(100);
    expect(await api.ratings.pending()).toEqual(expect.arrayContaining([expect.objectContaining({ ride: expect.objectContaining({ id: rideId }) })]));
  });

  it('only participants can see live location', async () => {
    await api.demo!.signInAs('passenger');
    const rideId = await api.demo!.startLiveDemoRide();
    expect(await api.live.getLocation(rideId)).not.toBeNull();
    await api.demo!.signInAs('driver');
    expect(isApiError(await rejection(api.live.getLocation(rideId)), 'forbidden')).toBe(true);
    await api.demo!.signInAs('admin');
    expect(await api.live.getLocation(rideId)).not.toBeNull();
  });

  it('sends ride-starting-soon reminders once', async () => {
    await api.demo!.signInAs('passenger');
    const { items } = await api.rides.listMine({ tab: 'upcoming', page: 1, pageSize: 10 });
    const mine = items.find((item) => item.role === 'passenger' && item.passengerStatus === 'confirmed')!;
    const departure = new Date(mine.ride.departAt).getTime();
    clockOffsetMs = departure - Date.now() - 20 * 60_000;
    api.tick();
    api.tick();
    const reminders = (await api.notifications.list({ page: 1, pageSize: 50 })).items.filter(
      (n) => n.type === 'ride_starting_soon' && n.data.rideId === mine.ride.id,
    );
    expect(reminders.length).toBeGreaterThanOrEqual(1);
    expect(new Set(reminders.map((n) => n.id)).size).toBe(reminders.length);
  });
});

describe('seed data and queries', () => {
  it('seeds a realistic marketplace', async () => {
    await api.demo!.signInAs('admin');
    const users = await api.admin.listUsers({ page: 1, pageSize: 100 });
    expect(users.total).toBeGreaterThanOrEqual(20);
    expect(users.total).toBeLessThanOrEqual(35);
    const rides = await api.admin.listRides({ page: 1, pageSize: 1 });
    expect(rides.total).toBeGreaterThanOrEqual(20);
    const reports = await api.admin.listReports({ page: 1, pageSize: 20 });
    expect(reports.items.map((r) => r.status)).toEqual(expect.arrayContaining(['open', 'reviewing', 'resolved', 'dismissed']));
    expect(users.items.every((u) => u.isDemo)).toBe(true);
  });

  it('reproduces the showcase driver card: 4.8★ over 42 rides', async () => {
    await api.demo!.signInAs('passenger');
    const aryan = (await api.messages.listThreads()).find((t) => t.counterpart.fullName === 'Aryan Jadhav')!.counterpart;
    expect(aryan.ridesCompleted).toBe(42);
    expect(aryan.ratingAvg).toBeGreaterThanOrEqual(4.7);
    expect(aryan.ratingAvg).toBeLessThanOrEqual(4.9);
  });

  it('gives the passenger persona an impact history', async () => {
    await api.demo!.signInAs('passenger');
    const impact = await api.profiles.getImpact();
    expect(impact.sharedRides).toBe(18);
    expect(impact.co2AvoidedKg).toBeGreaterThan(20);
    expect(impact.weekly.length).toBe(8);
  });

  it('finds smart matches for the passenger persona on the Nallagandla corridor', async () => {
    await api.demo!.signInAs('passenger');
    const result = await api.rides.search({
      from: place('nallagandla'),
      to: place('campus'),
      date: toLocalDateString(addDays(now(), 1)),
      time: '09:00',
      timeMode: 'arrive',
      passengers: 1,
      departureWindowMin: 90,
      minSeats: 1,
      minRating: 0,
      preferences: { smoking: 'any', music: 'any', vehicle: 'any', womenOnly: false },
    });
    expect(result.matches.length).toBeGreaterThan(0);
    expect(result.matches[0]!.score).toBeGreaterThanOrEqual(70);
    const scores = result.matches.map((m) => m.score);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
    // The persona already holds a seat on Aryan's ride tomorrow, so it must not be offered again.
    const own = (await api.rides.listMine({ tab: 'upcoming', page: 1, pageSize: 20 })).items.map((i) => i.ride.id);
    expect(result.matches.every((m) => !own.includes(m.ride.id))).toBe(true);
  });

  it('returns popular routes including curated corridors and member-created ones', async () => {
    await signUpVerified('Route Maker', 'route.maker@example.com');
    await api.rides.create(
      rideInput({
        origin: place('madhapur'),
        stops: [place('hitec-city')],
        destination: place('campus'),
        distanceKm: 20,
        durationMin: 45,
        time: '11:30',
      }),
    );
    const routes = await api.rides.popularRoutes();
    const names = routes.map((r) => `${r.originName} → ${r.destinationName}`);
    expect(names).toContain('Nallagandla → VNRVJIET');
    expect(names).toContain('Madhapur → VNRVJIET');
    expect(routes.find((r) => r.originName === 'Madhapur')?.isSeed).toBe(false);
    expect(routes.find((r) => r.originName === 'Nallagandla')?.isSeed).toBe(true);
  });

  it('produces admin analytics with anonymised density', async () => {
    await api.demo!.signInAs('admin');
    const analytics = await api.admin.getAnalytics();
    expect(analytics.metrics.verifiedUsers).toBeGreaterThan(15);
    expect(analytics.metrics.completedRides).toBeGreaterThan(100);
    expect(analytics.metrics.averageRating).toBeGreaterThan(3.5);
    expect(analytics.ridesOverTime).toHaveLength(30);
    expect(analytics.peakDepartureTimes.length).toBeGreaterThan(5);
    expect(analytics.density.every((cell) => cell.count >= 3)).toBe(true);
    expect(analytics.completion.rate).toBeGreaterThan(80);
    expect(JSON.stringify(analytics)).not.toMatch(/@demo\.smartride/);
  });

  it('paginates and filters users for admins', async () => {
    await api.demo!.signInAs('admin');
    const first = await api.admin.listUsers({ page: 1, pageSize: 10 });
    const second = await api.admin.listUsers({ page: 2, pageSize: 10 });
    expect(first.items).toHaveLength(10);
    expect(first.hasMore).toBe(true);
    expect(new Set([...first.items, ...second.items].map((u) => u.id)).size).toBe(20);
    const pending = await api.admin.listUsers({ page: 1, pageSize: 10, verification: 'pending' });
    expect(pending.items.every((u) => u.verificationStatus === 'pending')).toBe(true);
    expect(pending.total).toBeGreaterThanOrEqual(2);
  });

  it('never exposes private fields on public profiles', async () => {
    await api.demo!.signInAs('passenger');
    const profile = await api.profiles.getPublic((await api.messages.listThreads())[0]!.counterpart.id);
    expect(profile).not.toHaveProperty('email');
    expect(profile).not.toHaveProperty('phone');
    expect(profile).not.toHaveProperty('gender');
  });

  it('resets demo data on request', async () => {
    await signUpVerified('Temp User', 'temp@example.com');
    await api.demo!.resetData();
    expect(isApiError(await rejection(api.profiles.getMe()), 'unauthenticated')).toBe(true);
    await api.demo!.signInAs('admin');
    const users = await api.admin.listUsers({ page: 1, pageSize: 100, query: 'temp@example.com' });
    expect(users.total).toBe(0);
  });

  it('simulates network failure when switched on', async () => {
    await api.demo!.signInAs('passenger');
    api.demo!.setNetworkFailure(true);
    expect(isApiError(await rejection(api.profiles.getMe()), 'network')).toBe(true);
    api.demo!.setNetworkFailure(false);
    await expect(api.profiles.getMe()).resolves.toBeDefined();
  });
});

describe('safety data', () => {
  it('stores emergency contacts and saved places per user, with limits', async () => {
    await signUpVerified('Safety First', 'safety@example.com');
    const contact = await api.safety.saveEmergencyContact({ name: 'Parent One', phone: '9123456780', relationship: 'Parent' });
    expect(contact.isPrimary).toBe(true);
    expect(contact.phone).toBe('+919123456780');
    await api.safety.saveEmergencyContact({ name: 'Friend Two', phone: '9123456781', relationship: 'Friend' });
    await api.safety.saveEmergencyContact({ name: 'Sibling Three', phone: '9123456782', relationship: 'Sibling' });
    expect(isApiError(await rejection(api.safety.saveEmergencyContact({ name: 'Too Many', phone: '9123456783', relationship: 'Friend' })), 'validation')).toBe(true);
    expect(isApiError(await rejection(api.safety.saveEmergencyContact({ name: 'Bad Phone', phone: '123', relationship: 'Friend' })), 'validation')).toBe(true);
    await api.safety.deleteEmergencyContact(contact.id);
    const remaining = await api.safety.listEmergencyContacts();
    expect(remaining).toHaveLength(2);
    expect(remaining.filter((c) => c.isPrimary)).toHaveLength(1);

    await api.auth.signOut();
    await signUpVerified('Someone Else', 'else@example.com');
    expect(await api.safety.listEmergencyContacts()).toHaveLength(0);
    expect(isApiError(await rejection(api.safety.deleteEmergencyContact(contact.id)), 'not_found')).toBe(true);
  });

  it('files reports that administrators can review and resolve', async () => {
    await api.demo!.signInAs('passenger');
    const upcoming = await api.rides.listMine({ tab: 'upcoming', page: 1, pageSize: 5 });
    const ride = upcoming.items.find((i) => i.role === 'passenger')!;
    const report = await api.reports.create({ category: 'safety', details: 'Driver was not wearing a helmet on the bike.', rideId: ride.ride.id, targetUserId: ride.ride.driverId });
    expect(report.status).toBe('open');
    expect(isApiError(await rejection(api.reports.create({ category: 'safety', details: 'short' })), 'validation')).toBe(true);

    await api.demo!.signInAs('admin');
    const queue = await api.admin.listReports({ page: 1, pageSize: 20, status: 'active' });
    expect(queue.items.some((r) => r.id === report.id)).toBe(true);
    expect(isApiError(await rejection(api.admin.resolveReport(report.id, { status: 'resolved' })), 'validation')).toBe(true);
    const resolved = await api.admin.resolveReport(report.id, { status: 'resolved', note: 'Spoke with the driver.' });
    expect(resolved.status).toBe('resolved');
    expect(resolved.resolvedBy).not.toBeNull();
  });
});
