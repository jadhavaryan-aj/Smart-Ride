import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/errors';
import { createRateLimiter } from '@/lib/rateLimit';
import { addDays, toLocalDateString } from '@/lib/time';
import type { CreateRideInput } from '@/types/api';
import { createAdminService } from './admin';
import { createMessageService, createNotificationService } from './community';
import type { SupabaseContext } from './db';
import { toApiError } from './errors';
import { createRequestService, createRideService } from './rides';
import { formerMember, toListing, toMessage, toNotification, toPublicProfile, toRide, type PublicProfileRow, type RideRow } from './rows';

const ME = '11111111-1111-4111-8111-111111111111';
const RIDE = '22222222-2222-4222-8222-222222222222';
const OTHER = '33333333-3333-4333-8333-333333333333';

type RpcReply = { data?: unknown; error?: { code?: string; message: string } };

/** A client that only knows `rpc` and the session — enough to prove argument mapping and error handling. */
function fakeContext(reply: RpcReply | ((fn: string, args: Record<string, unknown>) => RpcReply) = { data: null }) {
  const rpc = vi.fn(async (fn: string, args: Record<string, unknown> = {}) => {
    const answer = typeof reply === 'function' ? reply(fn, args) : reply;
    return { data: answer.data ?? null, error: answer.error ?? null };
  });
  const client = {
    rpc,
    auth: { getSession: async () => ({ data: { session: { user: { id: ME } } }, error: null }) },
  } as unknown as SupabaseClient;
  const ctx: SupabaseContext = {
    client,
    limiter: createRateLimiter(),
    requireUserId: async () => ME,
  };
  return { ctx, rpc };
}

describe('toApiError', () => {
  const code = (value: string, message: string) => toApiError({ code: value, message });

  it('passes ApiErrors through untouched', () => {
    const original = new ApiError('conflict', 'Already done.');
    expect(toApiError(original)).toBe(original);
  });

  it('maps network failures', () => {
    expect(toApiError(new TypeError('Failed to fetch')).code).toBe('network');
    expect(toApiError({ message: 'NetworkError when attempting to fetch resource.' }).code).toBe('network');
  });

  it('maps our SQLSTATEs and keeps our friendly messages', () => {
    expect(code('28000', 'Please sign in to continue.').code).toBe('unauthenticated');
    expect(code('P0002', 'That ride was not found.')).toMatchObject({ code: 'not_found', message: 'That ride was not found.' });
    expect(code('53400', 'You are doing that too quickly.').code).toBe('rate_limited');
    expect(code('42501', 'Only the driver can respond to requests.')).toMatchObject({ code: 'forbidden', message: 'Only the driver can respond to requests.' });
  });

  it('tells state conflicts apart from bad input', () => {
    expect(code('P0001', 'You have already requested or joined this ride.').code).toBe('conflict');
    expect(code('P0001', 'Not enough seats left on this ride.').code).toBe('conflict');
    expect(code('P0001', 'Choose between 1 and 4 seats.').code).toBe('validation');
  });

  it('never leaks engine messages to the user', () => {
    const forbidden = code('42501', 'permission denied for table rides');
    expect(forbidden.code).toBe('forbidden');
    expect(forbidden.message).not.toMatch(/rides|permission denied/);
    const rls = code('42501', 'new row violates row-level security policy for table "reports"');
    expect(rls.message).not.toMatch(/reports|row-level/);
    const invalid = code('P0001', 'invalid input syntax for type uuid: "abc"');
    expect(invalid.code).toBe('validation');
    expect(invalid.message).not.toMatch(/uuid|syntax/);
    const unknown = toApiError({ code: 'XX000', message: 'relation "secret_table" does not exist' });
    expect(unknown).toMatchObject({ code: 'unknown', message: 'Something went wrong. Try again.' });
  });

  it('maps constraint violations and expired sessions', () => {
    expect(code('23505', 'duplicate key value violates unique constraint "x"').code).toBe('conflict');
    expect(code('23514', 'new row for relation "rides" violates check constraint').code).toBe('validation');
    expect(code('22P02', 'invalid input syntax for type uuid').code).toBe('validation');
    expect(toApiError({ message: 'JWT expired' }).code).toBe('unauthenticated');
    expect(toApiError({ status: 401, message: 'nope' }).code).toBe('unauthenticated');
  });
});

describe('row mappers', () => {
  const profileRow: PublicProfileRow = {
    id: OTHER,
    full_name: 'Aryan Jadhav',
    role: 'student',
    department: 'CSE',
    year: 3,
    avatar_url: null,
    bio: null,
    verification_status: 'verified',
    rating_avg: '4.80',
    rating_count: 42,
    member_since: '2026-01-01T00:00:00Z',
    is_demo: false,
    rides_offered: 10,
    rides_joined: 2,
    rides_completed: 11,
    preferred_travel_time: null,
    preferred_ride_type: null,
    smoking: null,
    music: null,
  };
  const rideRow: RideRow = {
    id: RIDE,
    driver_id: OTHER,
    origin_name: 'Nallagandla',
    destination_name: 'VNRVJIET',
    departs_at: '2026-10-06T02:30:00Z',
    duration_min: 40,
    distance_km: '11.2',
    seats_total: 3,
    seats_taken: 1,
    vehicle_type: 'car',
    vehicle_label: 'White Swift',
    smoking: 'not_allowed',
    music: 'soft',
    gender_policy: 'anyone',
    auto_accept: false,
    recurrence: null,
    series_id: null,
    notes: null,
    status: 'scheduled',
    cancel_reason: null,
    is_demo: false,
    created_at: '2026-10-01T00:00:00Z',
    updated_at: '2026-10-01T00:00:00Z',
    ride_stops: [
      { id: 's3', ride_id: RIDE, position: 2, kind: 'destination', name: 'VNRVJIET', lat: 17.5397, lng: 78.3866, eta_offset_min: 40 },
      { id: 's1', ride_id: RIDE, position: 0, kind: 'origin', name: 'Nallagandla', lat: 17.4698, lng: 78.3085, eta_offset_min: 0 },
      { id: 's2', ride_id: RIDE, position: 1, kind: 'stop', name: 'Lingampally', lat: 17.493, lng: 78.318, eta_offset_min: 12 },
    ],
  };

  it('converts numerics and fills preference defaults for public profiles', () => {
    const profile = toPublicProfile(profileRow);
    expect(profile).toMatchObject({ fullName: 'Aryan Jadhav', ratingAvg: 4.8, ridesCompleted: 11 });
    expect(profile.preferences).toEqual({ preferredTravelTime: 'morning', preferredRideType: 'any', smoking: 'no_smoking', music: 'any' });
    expect(profile).not.toHaveProperty('email');
  });

  it('derives ride fields and orders the stops', () => {
    const ride = toRide(rideRow);
    expect(ride.stops.map((stop) => stop.name)).toEqual(['Nallagandla', 'Lingampally', 'VNRVJIET']);
    expect(ride).toMatchObject({ distanceKm: 11.2, seatsAvailable: 2, recurrence: { kind: 'none', days: [], weeks: 1 } });
    expect(ride.origin.name).toBe('Nallagandla');
    expect(ride.destination.name).toBe('VNRVJIET');
    expect(new Date(ride.arriveAt).getTime() - new Date(ride.departAt).getTime()).toBe(40 * 60_000);
    expect(toListing(rideRow, toPublicProfile(profileRow)).driver.id).toBe(OTHER);
  });

  it('maps messages and notifications defensively', () => {
    const message = toMessage({ id: 'm', ride_id: RIDE, thread_user_id: ME, sender_id: OTHER, body: 'Hi', read_by: null, is_auto_reply: false, created_at: 'x' });
    expect(message.readBy).toEqual([]);
    expect(message).not.toHaveProperty('isAutoReply');
    const note = toNotification({ id: 'n', user_id: ME, type: 'new_message', title: 't', body: 'b', data: null, read_at: null, created_at: 'x' });
    expect(note.data).toEqual({});
  });

  it('has a stand-in for members who are no longer visible', () => {
    expect(formerMember(OTHER)).toMatchObject({ id: OTHER, fullName: 'Former member', ratingCount: 0 });
  });
});

describe('request service', () => {
  const requestRow = {
    id: 'r1', ride_id: RIDE, passenger_id: ME, seats: 2, pickup_name: 'Lingampally', pickup_lat: 17.49, pickup_lng: 78.31, pickup_kind: 'stop',
    dropoff_name: 'VNRVJIET', dropoff_lat: 17.53, dropoff_lng: 78.38, walk_distance_m: 120, detour_min: 2, message: null, match_score: 88,
    status: 'pending', responded_at: null, created_at: 'x', updated_at: 'x',
  };

  it('sends clean, rounded arguments and maps the reply', async () => {
    const { ctx, rpc } = fakeContext({ data: { request: requestRow, confirmed: true } });
    const result = await createRequestService(ctx).create({
      rideId: RIDE,
      seats: 2,
      pickup: { name: '  <b>Lingampally</b>  Station ', lat: 17.49, lng: 78.31 },
      pickupKind: 'stop',
      walkDistanceM: 119.6,
      detourMin: 1.6,
      message: '  See you there  ',
      matchScore: 87.6,
    });
    expect(rpc).toHaveBeenCalledWith('request_ride', {
      p_ride_id: RIDE,
      p_seats: 2,
      p_pickup: { name: 'Lingampally Station', lat: 17.49, lng: 78.31 },
      p_pickup_kind: 'stop',
      p_walk_distance_m: 120,
      p_detour_min: 2,
      p_message: 'See you there',
      p_match_score: 88,
    });
    expect(result.confirmed).toBe(true);
    expect(result.request).toMatchObject({ id: 'r1', seats: 2, pickup: { name: 'Lingampally' }, matchScore: 88 });
  });

  it('rejects impossible seat counts before calling the database', async () => {
    const { ctx, rpc } = fakeContext();
    const service = createRequestService(ctx);
    await expect(service.create({ rideId: RIDE, seats: 9, pickup: { name: 'X Place', lat: 1, lng: 1 }, pickupKind: 'stop', walkDistanceM: 0, detourMin: 0 })).rejects.toMatchObject({ code: 'validation' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('turns database failures into safe errors', async () => {
    const { ctx } = fakeContext({ error: { code: 'P0001', message: 'Not enough seats left on this ride.' } });
    await expect(
      createRequestService(ctx).create({ rideId: RIDE, seats: 1, pickup: { name: 'Gate', lat: 1, lng: 1 }, pickupKind: 'stop', walkDistanceM: 0, detourMin: 0 }),
    ).rejects.toMatchObject({ code: 'conflict', message: 'Not enough seats left on this ride.' });

    const limited = fakeContext({ error: { code: '53400', message: 'too fast' } });
    await expect(createRequestService(limited.ctx).respond('r1', 'accept')).rejects.toMatchObject({ code: 'rate_limited' });
  });

  it('calls the right function for each action', async () => {
    const { ctx, rpc } = fakeContext({ data: requestRow });
    const service = createRequestService(ctx);
    await service.respond('r1', 'reject');
    await service.cancel('r1');
    await service.leave(RIDE);
    expect(rpc.mock.calls.map(([fn, args]) => [fn, args])).toEqual([
      ['respond_to_request', { p_request_id: 'r1', p_decision: 'reject' }],
      ['cancel_request', { p_request_id: 'r1' }],
      ['leave_ride', { p_ride_id: RIDE }],
    ]);
  });
});

describe('ride service', () => {
  const tomorrow = toLocalDateString(addDays(new Date(), 1));
  const input = (overrides: Partial<CreateRideInput> = {}): CreateRideInput => ({
    origin: { name: 'Nallagandla', lat: 17.4698, lng: 78.3085 },
    destination: { name: 'VNRVJIET, Bachupally', lat: 17.5397, lng: 78.3866 },
    stops: [{ name: 'Lingampally', lat: 17.493, lng: 78.318 }],
    date: tomorrow,
    time: '08:15',
    recurrence: { kind: 'none', days: [], weeks: 1 },
    vehicleType: 'car',
    vehicleLabel: '  White   Swift ',
    seatsTotal: 3,
    autoAccept: false,
    preferences: { smoking: 'not_allowed', music: 'soft', genderPolicy: 'anyone' },
    notes: '  Meet at the gate  ',
    distanceKm: 11.24,
    durationMin: 35.4,
    ...overrides,
  });

  it('validates a draft before touching the database', async () => {
    const { ctx, rpc } = fakeContext();
    await expect(createRideService(ctx).create(input({ vehicleLabel: '' }))).rejects.toMatchObject({ code: 'validation' });
    await expect(createRideService(ctx).create(input({ seatsTotal: 9 }))).rejects.toMatchObject({ code: 'validation' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('cancel defaults to a single ride and sanitises the reason', async () => {
    const { ctx, rpc } = fakeContext();
    await createRideService(ctx).cancel(RIDE);
    await createRideService(ctx).cancel(RIDE, { scope: 'series', reason: ' Car   trouble ' });
    expect(rpc.mock.calls).toEqual([
      ['cancel_ride', { p_ride_id: RIDE, p_scope: 'single', p_reason: null }],
      ['cancel_ride', { p_ride_id: RIDE, p_scope: 'series', p_reason: 'Car trouble' }],
    ]);
  });

  it('treats a malformed id as "not found" without a database round trip', async () => {
    const { ctx, rpc } = fakeContext();
    await expect(createRideService(ctx).getDetail('not-a-uuid')).rejects.toMatchObject({ code: 'not_found' });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('messages, notifications and admin', () => {
  it('rejects empty and over-long messages client-side', async () => {
    const { ctx, rpc } = fakeContext();
    const service = createMessageService(ctx);
    await expect(service.send(RIDE, ME, '   ')).rejects.toMatchObject({ code: 'validation' });
    await expect(service.send(RIDE, ME, 'x'.repeat(501))).rejects.toMatchObject({ code: 'validation' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('sends a sanitised message and reads the unread count', async () => {
    const message = { id: 'm1', ride_id: RIDE, thread_user_id: ME, sender_id: ME, body: 'Hello', read_by: [ME], is_auto_reply: false, created_at: 'x' };
    const { ctx, rpc } = fakeContext((fn) => ({ data: fn === 'unread_message_count' ? 4 : message }));
    const service = createMessageService(ctx);
    expect((await service.send(RIDE, ME, '  Hello <script>x</script>  ')).body).toBe('Hello');
    expect(rpc).toHaveBeenCalledWith('send_message', { p_ride_id: RIDE, p_thread_user_id: ME, p_body: 'Hello x' });
    expect(await service.unreadCount()).toBe(4);
  });

  it('rejects a malformed notification id locally', async () => {
    const { ctx } = fakeContext();
    await expect(createNotificationService(ctx).markRead('nope')).rejects.toMatchObject({ code: 'not_found' });
  });

  it('insists on a reason when rejecting verification or closing a report', async () => {
    const { ctx, rpc } = fakeContext();
    const admin = createAdminService(ctx);
    await expect(admin.setVerification(OTHER, 'rejected')).rejects.toMatchObject({ code: 'validation' });
    await expect(admin.resolveReport(RIDE, { status: 'resolved' })).rejects.toMatchObject({ code: 'validation' });
    await expect(admin.resolveReport(RIDE, { status: 'dismissed', note: '   ' })).rejects.toMatchObject({ code: 'validation' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('forwards admin decisions to the guarded functions', async () => {
    const { ctx, rpc } = fakeContext({ data: null });
    const admin = createAdminService(ctx);
    await admin.setVerification(OTHER, 'verified');
    await admin.setAccountStatus(OTHER, 'suspended', ' Repeated reports ');
    expect(rpc.mock.calls).toEqual([
      ['admin_set_verification', { p_user_id: OTHER, p_status: 'verified', p_reason: null }],
      ['admin_set_account_status', { p_user_id: OTHER, p_status: 'suspended', p_reason: 'Repeated reports' }],
    ]);
  });

  it('surfaces a server-side admin refusal as forbidden', async () => {
    const { ctx } = fakeContext({ error: { code: '42501', message: 'This area is for administrators only.' } });
    await expect(createAdminService(ctx).setVerification(OTHER, 'verified')).rejects.toMatchObject({
      code: 'forbidden',
      message: 'This area is for administrators only.',
    });
  });
});
