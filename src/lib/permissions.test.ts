import { describe, expect, it } from 'vitest';
import { assertCan, can, isAdmin, isVerified, type Actor, type PermissionContext } from './permissions';

const actor = (patch: Partial<Actor> = {}): Actor => ({
  id: 'u-passenger',
  role: 'student',
  verificationStatus: 'verified',
  accountStatus: 'active',
  ...patch,
});

const ride = (patch: Partial<NonNullable<PermissionContext['ride']>> = {}): NonNullable<PermissionContext['ride']> => ({
  driverId: 'u-driver',
  status: 'scheduled',
  passengerIds: ['u-passenger'],
  ...patch,
});

describe('authentication and account state', () => {
  it('denies anonymous users everything', () => {
    expect(can(null, 'ride.view').allowed).toBe(false);
    expect(can(null, 'report.create').allowed).toBe(false);
  });

  it('denies suspended accounts everything, including reports', () => {
    const suspended = actor({ accountStatus: 'suspended' });
    for (const permission of ['ride.view', 'ride.create', 'request.create', 'report.create', 'admin.access'] as const) {
      expect(can(suspended, permission, { ride: ride() }).allowed).toBe(false);
    }
  });

  it('only counts verified, active members as verified', () => {
    expect(isVerified(actor())).toBe(true);
    expect(isVerified(actor({ verificationStatus: 'pending' }))).toBe(false);
    expect(isVerified(actor({ verificationStatus: 'rejected' }))).toBe(false);
    expect(isVerified(null)).toBe(false);
  });
});

describe('campus verification gating', () => {
  it('lets unverified members sign in but not browse, offer or join rides', () => {
    const pending = actor({ verificationStatus: 'pending' });
    expect(can(pending, 'ride.view').allowed).toBe(false);
    expect(can(pending, 'ride.create').allowed).toBe(false);
    expect(can(pending, 'request.create', { ride: ride({ passengerIds: [] }) }).allowed).toBe(false);
  });

  it('lets verified members browse and offer rides', () => {
    expect(can(actor(), 'ride.view').allowed).toBe(true);
    expect(can(actor(), 'ride.create').allowed).toBe(true);
  });

  it('lets a participant still see their own ride when unverified', () => {
    const pending = actor({ verificationStatus: 'pending' });
    expect(can(pending, 'ride.view', { ride: ride() }).allowed).toBe(true);
  });
});

describe('ride ownership', () => {
  const driver = actor({ id: 'u-driver' });

  it('lets only the driver modify, cancel and advance a ride', () => {
    for (const permission of ['ride.modify', 'ride.cancel', 'ride.advance'] as const) {
      expect(can(driver, permission, { ride: ride() }).allowed).toBe(true);
      expect(can(actor(), permission, { ride: ride() }).allowed).toBe(false);
    }
  });

  it('blocks changes to finished rides', () => {
    expect(can(driver, 'ride.cancel', { ride: ride({ status: 'completed' }) }).allowed).toBe(false);
    expect(can(driver, 'ride.advance', { ride: ride({ status: 'cancelled' }) }).allowed).toBe(false);
  });

  it('blocks editing once a ride has started and cancelling a ride in progress', () => {
    expect(can(driver, 'ride.modify', { ride: ride({ status: 'boarding' }) }).allowed).toBe(false);
    expect(can(driver, 'ride.cancel', { ride: ride({ status: 'in_progress' }) }).allowed).toBe(false);
    expect(can(driver, 'ride.cancel', { ride: ride({ status: 'boarding' }) }).allowed).toBe(true);
  });

  it('lets only the driver publish live location', () => {
    expect(can(driver, 'live.publish', { ride: ride({ status: 'in_progress' }) }).allowed).toBe(true);
    expect(can(actor(), 'live.publish', { ride: ride({ status: 'in_progress' }) }).allowed).toBe(false);
    expect(can(driver, 'live.publish', { ride: ride({ status: 'completed' }) }).allowed).toBe(false);
  });

  it('shows live location to participants and admins only', () => {
    const context = { ride: ride({ status: 'in_progress' }) };
    expect(can(actor(), 'live.view', context).allowed).toBe(true);
    expect(can(actor({ id: 'stranger' }), 'live.view', context).allowed).toBe(false);
    expect(can(actor({ id: 'a', role: 'admin' }), 'live.view', context).allowed).toBe(true);
  });
});

describe('requests', () => {
  it('prevents joining your own ride', () => {
    expect(can(actor({ id: 'u-driver' }), 'request.create', { ride: ride() }).allowed).toBe(false);
  });

  it('prevents joining rides that are no longer scheduled', () => {
    expect(can(actor(), 'request.create', { ride: ride({ status: 'started' }) }).allowed).toBe(false);
  });

  it('restricts women-only rides to women passengers', () => {
    const womenOnly = { ride: ride({ womenOnly: true, passengerIds: [] }) };
    expect(can(actor(), 'request.create', { ...womenOnly, actorGender: 'male' }).allowed).toBe(false);
    expect(can(actor(), 'request.create', { ...womenOnly, actorGender: 'female' }).allowed).toBe(true);
  });

  it('lets only the driver respond to pending requests', () => {
    const request = { passengerId: 'u-passenger', status: 'pending' as const };
    expect(can(actor({ id: 'u-driver' }), 'request.respond', { ride: ride(), request }).allowed).toBe(true);
    expect(can(actor(), 'request.respond', { ride: ride(), request }).allowed).toBe(false);
    expect(
      can(actor({ id: 'u-driver' }), 'request.respond', { ride: ride(), request: { ...request, status: 'accepted' } }).allowed,
    ).toBe(false);
  });

  it('lets only the requester cancel their request', () => {
    const request = { passengerId: 'u-passenger', status: 'pending' as const };
    expect(can(actor(), 'request.cancel', { request }).allowed).toBe(true);
    expect(can(actor({ id: 'other' }), 'request.cancel', { request }).allowed).toBe(false);
  });
});

describe('messages', () => {
  it('limits a thread to the driver and the passenger it belongs to', () => {
    const context = { ride: ride(), threadUserId: 'u-passenger' };
    expect(can(actor(), 'message.read', context).allowed).toBe(true);
    expect(can(actor({ id: 'u-driver' }), 'message.read', context).allowed).toBe(true);
    expect(can(actor({ id: 'nosy-student' }), 'message.read', context).allowed).toBe(false);
    expect(can(actor({ id: 'nosy-admin', role: 'admin' }), 'message.read', context).allowed).toBe(false);
  });
});

describe('ratings', () => {
  const completed = ride({ status: 'completed', passengerIds: ['u-passenger', 'u-other'] });

  it('requires a completed ride', () => {
    const scheduled = ride({ passengerIds: ['u-passenger'] });
    expect(can(actor(), 'rating.create', { ride: scheduled, rating: { raterId: 'u-passenger', rateeId: 'u-driver' } }).allowed).toBe(false);
  });

  it('lets passengers rate the driver and drivers rate passengers', () => {
    expect(can(actor(), 'rating.create', { ride: completed, rating: { raterId: 'u-passenger', rateeId: 'u-driver' } }).allowed).toBe(true);
    expect(
      can(actor({ id: 'u-driver' }), 'rating.create', { ride: completed, rating: { raterId: 'u-driver', rateeId: 'u-passenger' } }).allowed,
    ).toBe(true);
  });

  it('blocks self-ratings, passenger-to-passenger ratings and outsiders', () => {
    expect(can(actor(), 'rating.create', { ride: completed, rating: { raterId: 'u-passenger', rateeId: 'u-passenger' } }).allowed).toBe(false);
    expect(can(actor(), 'rating.create', { ride: completed, rating: { raterId: 'u-passenger', rateeId: 'u-other' } }).allowed).toBe(false);
    expect(
      can(actor({ id: 'outsider' }), 'rating.create', { ride: completed, rating: { raterId: 'outsider', rateeId: 'u-driver' } }).allowed,
    ).toBe(false);
  });

  it('cannot rate on behalf of someone else', () => {
    expect(can(actor(), 'rating.create', { ride: completed, rating: { raterId: 'u-other', rateeId: 'u-driver' } }).allowed).toBe(false);
  });
});

describe('admin and privacy', () => {
  it('limits admin permissions to the admin role', () => {
    for (const permission of ['admin.access', 'admin.users.manage', 'admin.reports.manage'] as const) {
      expect(can(actor({ role: 'admin' }), permission).allowed).toBe(true);
      expect(can(actor({ role: 'faculty' }), permission).allowed).toBe(false);
      expect(can(actor({ role: 'staff' }), permission).allowed).toBe(false);
      expect(can(actor(), permission).allowed).toBe(false);
    }
    expect(isAdmin(actor({ role: 'admin' }))).toBe(true);
    expect(isAdmin(actor({ role: 'admin', accountStatus: 'suspended' }))).toBe(false);
  });

  it('exposes private profile data only to the owner and admins', () => {
    expect(can(actor(), 'profile.viewPrivate', { ownerId: 'u-passenger' }).allowed).toBe(true);
    expect(can(actor(), 'profile.viewPrivate', { ownerId: 'someone-else' }).allowed).toBe(false);
    expect(can(actor({ role: 'admin' }), 'profile.viewPrivate', { ownerId: 'someone-else' }).allowed).toBe(true);
  });

  it('allows editing only your own profile', () => {
    expect(can(actor(), 'profile.edit', { ownerId: 'u-passenger' }).allowed).toBe(true);
    expect(can(actor(), 'profile.edit', { ownerId: 'someone-else' }).allowed).toBe(false);
  });

  it('assertCan throws the supplied error with the decision reason', () => {
    expect(() =>
      assertCan(actor(), 'admin.access', {}, (decision) => new Error(decision.reason)),
    ).toThrow('administrators only');
    expect(() => assertCan(actor({ role: 'admin' }), 'admin.access', {}, () => new Error('nope'))).not.toThrow();
  });
});
