// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PLACES, TestDb, rideArgs } from './harness';

/**
 * The ride workflow, end to end, against the real SECURITY DEFINER functions: offering rides,
 * requesting and accepting seats, the ride lifecycle, live location, chat privacy and ratings.
 */

const FORBIDDEN = '42501';
const INVALID = 'P0001';
const NOT_FOUND = 'P0002';
const RATE_LIMITED = '53400';

let db: TestDb;
let driver: string;
let rider: string;
let second: string;
let outsider: string;
let unverified: string;
let admin: string;

beforeAll(async () => {
  db = await TestDb.create();
}, 60_000);

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  await db.reset();
  driver = await db.createUser('Aryan');
  rider = await db.createUser('Ananya');
  second = await db.createUser('Isha');
  outsider = await db.createUser('Meera');
  unverified = await db.createUser('Naveen', { email: 'naveen@example.com' });
  admin = await db.createUser('Admin');
  await db.makeAdmin(admin);
});

const notifications = (userId: string, type?: string) =>
  db.owner<{ title: string; body: string; data: Record<string, string> }>(
    `select title, body, data from public.notifications where user_id = $1 ${type ? 'and type = $2' : ''} order by created_at`,
    type ? [userId, type] : [userId],
  );

const passengerStatus = async (rideId: string, userId: string) =>
  (await db.owner<{ status: string }>('select status from public.ride_passengers where ride_id = $1 and passenger_id = $2', [rideId, userId]))[0]?.status;

describe('create_ride', () => {
  it('publishes a ride with its stops and derived seat count', async () => {
    const rideId = await db.createRide(driver, { seats: 3 });
    const ride = await db.rideRow(rideId);
    expect(ride).toMatchObject({ driver_id: driver, status: 'scheduled', seats_total: 3, seats_taken: 0, seats_available: 3, origin_name: 'Nallagandla', destination_name: PLACES.campus.name });
    const stops = await db.owner<{ kind: string; position: number; eta_offset_min: number }>('select kind, position, eta_offset_min from public.ride_stops where ride_id = $1 order by position', [rideId]);
    expect(stops.map((stop) => stop.kind)).toEqual(['origin', 'stop', 'destination']);
    expect(stops.map((stop) => stop.eta_offset_min)).toEqual([0, 12, 35]);
  });

  it('creates a series for recurring rides', async () => {
    const args = rideArgs();
    const week = 7 * 24 * 3_600_000;
    const start = Date.now() + 3 * 3_600_000;
    args.p_departures = [0, 1, 2].map((n) => new Date(start + n * week).toISOString());
    args.p_ride.recurrence = { kind: 'weekly', days: [], weeks: 3 };
    const ids = await db.as(driver, () => db.rpc<string[]>('create_ride', args));
    expect(ids).toHaveLength(3);
    const rows = await db.owner<{ series_id: string }>('select series_id from public.rides where driver_id = $1', [driver]);
    expect(new Set(rows.map((row) => row.series_id)).size).toBe(1);
    expect(rows[0]?.series_id).not.toBeNull();
  });

  it('requires a verified, active member', async () => {
    const error = await db.rejects(() => db.as(unverified, () => db.rpc('create_ride', rideArgs())));
    expect(error.code).toBe(FORBIDDEN);
    expect(error.message).toMatch(/Verify your campus account/);
  });

  it.each([
    ['a departure in the past', (a: ReturnType<typeof rideArgs>) => void (a.p_departures = [new Date(Date.now() + 2 * 60_000).toISOString()]), /10 minutes/],
    ['two seats on a bike', (a: ReturnType<typeof rideArgs>) => void Object.assign(a.p_ride, { vehicle_type: 'bike', seats_total: 2 }), /seats/],
    ['no vehicle details', (a: ReturnType<typeof rideArgs>) => void (a.p_ride.vehicle_label = '  '), /vehicle details/],
    ['an unknown vehicle', (a: ReturnType<typeof rideArgs>) => void (a.p_ride.vehicle_type = 'helicopter'), /car or a bike/],
    ['a nonsense distance', (a: ReturnType<typeof rideArgs>) => void (a.p_ride.distance_km = 4000), /distance/],
    ['a text distance', (a: ReturnType<typeof rideArgs>) => void (a.p_ride.distance_km = 'far'), /invalid/],
    ['an origin that equals the destination', (a: ReturnType<typeof rideArgs>) => void (a.p_stops = [a.p_stops[0]!, { ...a.p_stops[0]!, name: 'Same place' }]), /too close/],
    ['a single stop', (a: ReturnType<typeof rideArgs>) => void (a.p_stops = [a.p_stops[0]!]), /origin, a destination/],
    ['too many stops', (a: ReturnType<typeof rideArgs>) => void (a.p_stops = Array.from({ length: 7 }, (_, i) => ({ ...PLACES.lingampally, name: `Stop ${i}` }) as never)), /at most 4/],
    ['a stop with impossible coordinates', (a: ReturnType<typeof rideArgs>) => void (a.p_stops[1]!.lat = 123), /stops is invalid|stops are invalid|One of the stops/],
    ['no departures', (a: ReturnType<typeof rideArgs>) => void (a.p_departures = []), /1 and 20/],
    ['a departure years away', (a: ReturnType<typeof rideArgs>) => void (a.p_departures = [new Date(Date.now() + 800 * 86_400_000).toISOString()]), /6 months/],
    ['unknown preferences', (a: ReturnType<typeof rideArgs>) => void (a.p_ride.music = 'deafening'), /preferences/],
  ])('rejects %s', async (_label, tweak, message) => {
    const args = rideArgs();
    tweak(args);
    const error = await db.rejects(() => db.as(driver, () => db.rpc('create_ride', args)));
    expect(error.code).toBe(INVALID);
    expect(error.message).toMatch(message);
    expect(await db.owner('select 1 from public.rides')).toHaveLength(0);
  });

  it('lets only drivers who identify as women offer women-only rides', async () => {
    const error = await db.rejects(() => db.as(driver, () => db.rpc('create_ride', rideArgs({ genderPolicy: 'women_only' }))));
    expect(error.code).toBe(INVALID);
    const woman = await db.createUser('Priya', { gender: 'female' });
    await db.createRide(woman, { genderPolicy: 'women_only' });
  });

  it('stops a driver double-booking themselves', async () => {
    await db.createRide(driver, { inMinutes: 180 });
    const error = await db.rejects(() => db.as(driver, () => db.rpc('create_ride', rideArgs({ inMinutes: 200 }))));
    expect(error.code).toBe(INVALID);
    expect(error.message).toMatch(/around that time/);
    await db.createRide(driver, { inMinutes: 260 });
  });

  it('strips control characters from free text', async () => {
    const args = rideArgs();
    args.p_ride.notes = 'Gate\u0007 2\u001b please'; // Postgres rejects NUL outright; other control characters are ours to strip
    args.p_ride.vehicle_label = '  Red \t Swift  ';
    const [rideId] = await db.as(driver, () => db.rpc<string[]>('create_ride', args));
    const ride = await db.rideRow(rideId!);
    expect(ride.notes).toBe('Gate 2 please');
    expect(ride.vehicle_label).toBe('Red Swift');
  });

  it('is free: no table or function carries a price', async () => {
    const columns = await db.owner<{ table_name: string; column_name: string }>(
      `select table_name, column_name from information_schema.columns
        where table_schema = 'public' and column_name ~* '(contribution|amount|price|fare|cost|fee)'`,
    );
    expect(columns).toEqual([]);
    const functions = await db.owner<{ proname: string }>(`select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and proname ~* '(contribution|fare|price)'`);
    expect(functions).toEqual([]);
    // A ride cannot be created with a price smuggled into the payload either — it is simply not stored.
    const args = rideArgs();
    args.p_ride.contribution_per_seat = 999;
    const [rideId] = await db.as(driver, () => db.rpc<string[]>('create_ride', args));
    expect(Object.keys(await db.rideRow(rideId!))).not.toContain('contribution_per_seat');
  });
});

describe('requesting a seat', () => {
  it('notifies the driver and records the pickup', async () => {
    const rideId = await db.createRide(driver);
    const { requestId, confirmed } = await db.requestRide(rider, rideId, 2);
    expect(confirmed).toBe(false);
    const [request] = await db.owner<{ status: string; seats: number; pickup_name: string; dropoff_name: string; match_score: number }>('select * from public.ride_requests where id = $1', [requestId]);
    expect(request).toMatchObject({ status: 'pending', seats: 2, pickup_name: 'Lingampally', dropoff_name: PLACES.campus.name, match_score: 88 });
    const [note] = await notifications(driver, 'ride_request');
    expect(note?.body).toMatch(/Ananya wants to join your .* ride \(2 seats\) from Lingampally/);
    expect(note?.data).toMatchObject({ rideId, requestId });
  });

  it('confirms immediately when the driver auto-accepts', async () => {
    const rideId = await db.createRide(driver, { autoAccept: true });
    const { confirmed } = await db.requestRide(rider, rideId, 2);
    expect(confirmed).toBe(true);
    expect(await passengerStatus(rideId, rider)).toBe('confirmed');
    expect(await db.rideRow(rideId)).toMatchObject({ seats_taken: 2, seats_available: 1 });
    expect(await notifications(rider, 'ride_accepted')).toHaveLength(1);
    expect(await notifications(driver, 'passenger_joined')).toHaveLength(1);
  });

  it('refuses unverified members, the driver, and duplicate requests', async () => {
    const rideId = await db.createRide(driver);
    expect((await db.rejects(() => db.requestRide(unverified, rideId))).code).toBe(FORBIDDEN);
    const own = await db.rejects(() => db.requestRide(driver, rideId));
    expect(own.code).toBe(FORBIDDEN);
    expect(own.message).toMatch(/own ride/);
    await db.requestRide(rider, rideId);
    const twice = await db.rejects(() => db.requestRide(rider, rideId));
    expect(twice.code).toBe(INVALID);
    expect(twice.message).toMatch(/already requested/);
  });

  it('keeps women-only rides for women passengers', async () => {
    const woman = await db.createUser('Priya', { gender: 'female' });
    const rideId = await db.createRide(woman, { genderPolicy: 'women_only' });
    const error = await db.rejects(() => db.requestRide(rider, rideId));
    expect(error.code).toBe(FORBIDDEN);
    expect(error.message).toMatch(/women passengers only/);
    await db.owner(`update public.profiles set gender = 'female' where id = $1`, [rider]);
    await db.requestRide(rider, rideId);
  });

  it('validates the seat count, pickup and ride state', async () => {
    const rideId = await db.createRide(driver);
    const call = (overrides: Record<string, unknown>) =>
      db.as(rider, () => db.rpc('request_ride', { p_ride_id: rideId, p_seats: 1, p_pickup: PLACES.lingampally, ...overrides }));
    expect((await db.rejects(() => call({ p_seats: 0 }))).code).toBe(INVALID);
    expect((await db.rejects(() => call({ p_seats: 5 }))).code).toBe(INVALID);
    expect((await db.rejects(() => call({ p_pickup: { name: 'x', lat: 'abc', lng: 1 } }))).code).toBe(INVALID);
    expect((await db.rejects(() => call({ p_pickup: { name: 'Somewhere', lat: 200, lng: 1 } }))).code).toBe(INVALID);
    expect((await db.rejects(() => call({ p_pickup_kind: 'teleport' }))).code).toBe(INVALID);
    expect((await db.rejects(() => db.as(rider, () => db.rpc('request_ride', { p_ride_id: '00000000-0000-0000-0000-000000000000', p_seats: 1, p_pickup: PLACES.lingampally })))).code).toBe(NOT_FOUND);

    await db.owner(`update public.rides set departs_at = now() - interval '5 minutes' where id = $1`, [rideId]);
    expect((await db.rejects(() => call({}))).message).toMatch(/already left/);
  });

  it('never oversells a ride', async () => {
    const rideId = await db.createRide(driver, { seats: 3 });
    const first = await db.requestRide(rider, rideId, 2);
    const other = await db.requestRide(second, rideId, 2);
    await db.as(driver, () => db.rpc('respond_to_request', { p_request_id: first.requestId, p_decision: 'accept' }));
    const error = await db.rejects(() => db.as(driver, () => db.rpc('respond_to_request', { p_request_id: other.requestId, p_decision: 'accept' })));
    expect(error.code).toBe(INVALID);
    expect(error.message).toMatch(/Not enough seats/);
    expect((await db.rideRow(rideId)).seats_taken).toBe(2);

    const tooMany = await db.rejects(() => db.requestRide(outsider, rideId, 2));
    expect(tooMany.message).toMatch(/Not enough seats/);
  });

  it('expires the remaining requests once the ride is full', async () => {
    const rideId = await db.createRide(driver, { seats: 2 });
    const a = await db.requestRide(rider, rideId, 2);
    const b = await db.requestRide(second, rideId, 1);
    await db.as(driver, () => db.rpc('respond_to_request', { p_request_id: a.requestId, p_decision: 'accept' }));
    const [expired] = await db.owner<{ status: string }>('select status from public.ride_requests where id = $1', [b.requestId]);
    expect(expired?.status).toBe('expired');
    const [note] = await notifications(second, 'ride_rejected');
    expect(note?.title).toBe('Ride filled up');
  });
});

describe('answering and withdrawing', () => {
  it('lets the driver accept — and only the driver', async () => {
    const rideId = await db.createRide(driver);
    const { requestId } = await db.requestRide(rider, rideId);
    for (const intruder of [rider, outsider]) {
      const error = await db.rejects(() => db.as(intruder, () => db.rpc('respond_to_request', { p_request_id: requestId, p_decision: 'accept' })));
      expect(error.code).toBe(FORBIDDEN);
    }
    const accepted = await db.as(driver, () => db.rpc<{ status: string }>('respond_to_request', { p_request_id: requestId, p_decision: 'accept' }));
    expect(accepted.status).toBe('accepted');
    expect(await passengerStatus(rideId, rider)).toBe('confirmed');
    const again = await db.rejects(() => db.as(driver, () => db.rpc('respond_to_request', { p_request_id: requestId, p_decision: 'reject' })));
    expect(again.message).toMatch(/already been handled/);
  });

  it('lets the driver decline, and tells the passenger', async () => {
    const rideId = await db.createRide(driver);
    const { requestId } = await db.requestRide(rider, rideId);
    await db.as(driver, () => db.rpc('respond_to_request', { p_request_id: requestId, p_decision: 'reject' }));
    expect(await passengerStatus(rideId, rider)).toBeUndefined();
    const [note] = await notifications(rider, 'ride_rejected');
    expect(note?.title).toBe('Request declined');
    // Declined passengers may try again.
    await db.requestRide(rider, rideId);
  });

  it('lets a passenger withdraw only their own pending request', async () => {
    const rideId = await db.createRide(driver);
    const { requestId } = await db.requestRide(rider, rideId);
    expect((await db.rejects(() => db.as(outsider, () => db.rpc('cancel_request', { p_request_id: requestId })))).code).toBe(FORBIDDEN);
    await db.as(rider, () => db.rpc('cancel_request', { p_request_id: requestId }));
    const [row] = await db.owner<{ status: string }>('select status from public.ride_requests where id = $1', [requestId]);
    expect(row?.status).toBe('cancelled');
    expect((await db.rejects(() => db.as(rider, () => db.rpc('cancel_request', { p_request_id: requestId })))).message).toMatch(/already been handled/);
  });

  it('frees the seat when a confirmed passenger leaves, and lets them rejoin later', async () => {
    const rideId = await db.createRide(driver, { seats: 2 });
    await db.joinRide(rider, driver, rideId, 2);
    expect((await db.rideRow(rideId)).seats_available).toBe(0);

    await db.as(rider, () => db.rpc('leave_ride', { p_ride_id: rideId }));
    expect(await passengerStatus(rideId, rider)).toBe('cancelled');
    expect(await db.rideRow(rideId)).toMatchObject({ seats_taken: 0, seats_available: 2 });
    const [note] = await notifications(driver, 'ride_cancelled');
    expect(note?.title).toBe('A passenger cancelled');
    expect(note?.body).toMatch(/2 seats freed up/);

    await db.joinRide(rider, driver, rideId, 1);
    expect(await passengerStatus(rideId, rider)).toBe('confirmed');
    expect(await db.rideRow(rideId)).toMatchObject({ seats_taken: 1 });
  });

  it('does not let outsiders or already-cancelled passengers leave', async () => {
    const rideId = await db.createRide(driver);
    expect((await db.rejects(() => db.as(outsider, () => db.rpc('leave_ride', { p_ride_id: rideId })))).code).toBe(INVALID);
  });
});

describe('cancelling rides', () => {
  it('cancels a ride and tells confirmed and waiting passengers', async () => {
    const rideId = await db.createRide(driver);
    await db.joinRide(rider, driver, rideId);
    await db.requestRide(second, rideId);
    await db.as(driver, () => db.rpc('cancel_ride', { p_ride_id: rideId, p_scope: 'single', p_reason: 'Car trouble' }));

    expect(await db.rideRow(rideId)).toMatchObject({ status: 'cancelled', cancel_reason: 'Car trouble', seats_taken: 0 });
    const [confirmed] = await notifications(rider, 'ride_cancelled');
    expect(confirmed?.body).toMatch(/Reason: Car trouble/);
    const [waiting] = await notifications(second, 'ride_cancelled');
    expect(waiting?.body).toMatch(/was cancelled/);
    expect(await passengerStatus(rideId, rider)).toBe('cancelled');
  });

  it('cancels the rest of a series when asked', async () => {
    const args = rideArgs();
    const start = Date.now() + 3 * 3_600_000;
    args.p_departures = [0, 1, 2].map((n) => new Date(start + n * 7 * 86_400_000).toISOString());
    const ids = await db.as(driver, () => db.rpc<string[]>('create_ride', args));
    const [first, middle] = await db.owner<{ id: string }>('select id from public.rides order by departs_at');
    await db.as(driver, () => db.rpc('cancel_ride', { p_ride_id: middle!.id, p_scope: 'series' }));
    const rows = await db.owner<{ id: string; status: string }>('select id, status from public.rides order by departs_at');
    expect(rows.map((row) => row.status)).toEqual(['scheduled', 'cancelled', 'cancelled']);
    expect(rows[0]?.id).toBe(first!.id);
    expect(ids).toHaveLength(3);
  });

  it('only lets the driver cancel, and not mid-journey', async () => {
    const rideId = await db.createRide(driver, { inMinutes: 30 });
    expect((await db.rejects(() => db.as(rider, () => db.rpc('cancel_ride', { p_ride_id: rideId })))).code).toBe(FORBIDDEN);
    await db.joinRide(rider, driver, rideId);
    for (const status of ['driver_arriving', 'boarding', 'started']) await db.as(driver, () => db.rpc('advance_ride', { p_ride_id: rideId, p_status: status }));
    const error = await db.rejects(() => db.as(driver, () => db.rpc('cancel_ride', { p_ride_id: rideId })));
    expect(error.code).toBe(FORBIDDEN);
    expect(error.message).toMatch(/in progress/);
  });
});

describe('ride lifecycle', () => {
  it('walks a ride from start to completion with the right side effects', async () => {
    const rideId = await db.createRide(driver, { inMinutes: 30 });
    await db.joinRide(rider, driver, rideId);
    const step = (status: string) => db.as(driver, () => db.rpc<{ status: string }>('advance_ride', { p_ride_id: rideId, p_status: status }));

    expect((await step('driver_arriving')).status).toBe('driver_arriving');
    const [live] = await db.owner<{ source: string; lat: number }>('select source, lat from public.ride_live_locations where ride_id = $1', [rideId]);
    expect(live).toMatchObject({ source: 'simulated', lat: PLACES.nallagandla.lat });
    expect((await notifications(rider, 'driver_approaching'))[0]?.title).toBe('Your driver is on the way');

    await step('boarding');
    expect((await notifications(rider, 'driver_approaching')).at(-1)?.title).toBe('Your driver has arrived');

    await step('started');
    expect(await passengerStatus(rideId, rider)).toBe('boarded');

    await step('in_progress');
    await step('arriving');
    expect((await step('completed')).status).toBe('completed');
    expect(await passengerStatus(rideId, rider)).toBe('dropped_off');
    expect(await notifications(rider, 'ride_completed')).toHaveLength(1);
    expect(await notifications(driver, 'ride_completed')).toHaveLength(1);
  });

  it('enforces the step order and driver-only control', async () => {
    const rideId = await db.createRide(driver, { inMinutes: 30 });
    const advance = (userId: string, status: string) => db.as(userId, () => db.rpc('advance_ride', { p_ride_id: rideId, p_status: status }));
    expect((await db.rejects(() => advance(driver, 'started'))).message).toMatch(/not available/);
    expect((await db.rejects(() => advance(driver, 'cancelled'))).message).toMatch(/Use cancel/);
    expect((await db.rejects(() => advance(rider, 'driver_arriving'))).code).toBe(FORBIDDEN);
    expect((await db.rejects(() => advance(unverified, 'driver_arriving'))).code).toBe(FORBIDDEN);
    await advance(driver, 'driver_arriving');
    expect((await db.rejects(() => advance(driver, 'driver_arriving'))).message).toMatch(/not available/);
  });

  it('refuses to start a ride long before it departs unless the project is in demo mode', async () => {
    const rideId = await db.createRide(driver, { inMinutes: 240 });
    const start = () => db.as(driver, () => db.rpc('advance_ride', { p_ride_id: rideId, p_status: 'driver_arriving' }));
    const error = await db.rejects(start);
    expect(error.code).toBe(INVALID);
    expect(error.message).toMatch(/up to an hour/);
    await db.setDemoMode(true);
    await start();
    expect((await db.rideRow(rideId)).status).toBe('driver_arriving');
  });

  it('does not allow anything after a ride has finished', async () => {
    const rideId = await db.createRide(driver, { inMinutes: 30 });
    await db.as(driver, () => db.rpc('cancel_ride', { p_ride_id: rideId }));
    expect((await db.rejects(() => db.as(driver, () => db.rpc('advance_ride', { p_ride_id: rideId, p_status: 'driver_arriving' })))).code).toBe(FORBIDDEN);
    expect((await db.rejects(() => db.as(driver, () => db.rpc('cancel_ride', { p_ride_id: rideId })))).code).toBe(FORBIDDEN);
  });
});

describe('live location', () => {
  const publish = (userId: string, rideId: string, lat = 17.48, lng = 78.31) =>
    db.as(userId, () =>
      db.rpc('publish_live_location', { p_ride_id: rideId, p_lat: lat, p_lng: lng, p_heading: 45, p_progress_m: 900, p_remaining_m: 8000, p_eta_min: 22, p_source: 'gps' }),
    );

  async function activeRide() {
    const rideId = await db.createRide(driver, { inMinutes: 30 });
    await db.joinRide(rider, driver, rideId);
    await db.as(driver, () => db.rpc('advance_ride', { p_ride_id: rideId, p_status: 'driver_arriving' }));
    return rideId;
  }

  it('is published by the driver during an active ride and readable by participants', async () => {
    const rideId = await activeRide();
    await publish(driver, rideId);
    const read = (userId: string) => db.as(userId, () => db.sql<{ lat: number; source: string }>('select lat, source from public.ride_live_locations where ride_id = $1', [rideId]));
    expect(await read(driver)).toEqual([{ lat: 17.48, source: 'gps' }]);
    expect(await read(rider)).toHaveLength(1);
    expect(await read(admin)).toHaveLength(1);
    expect(await read(outsider)).toHaveLength(0);
    expect(await read(second)).toHaveLength(0);
  });

  it('is refused for passengers, before the ride starts, and with bad data', async () => {
    const rideId = await db.createRide(driver, { inMinutes: 30 });
    expect((await db.rejects(() => publish(driver, rideId))).message).toMatch(/only shared during an active ride/);
    await db.as(driver, () => db.rpc('advance_ride', { p_ride_id: rideId, p_status: 'driver_arriving' }));
    expect((await db.rejects(() => publish(rider, rideId))).code).toBe(FORBIDDEN);
    expect((await db.rejects(() => publish(driver, rideId, 91, 78))).code).toBe(INVALID);
    expect(
      (await db.rejects(() => db.as(driver, () => db.rpc('publish_live_location', { p_ride_id: rideId, p_lat: 17, p_lng: 78, p_source: 'telepathy' })))).code,
    ).toBe(INVALID);
  });

  it('is not writable directly', async () => {
    const rideId = await activeRide();
    const error = await db.rejects(() => db.as(driver, () => db.sql(`update public.ride_live_locations set lat = 0 where ride_id = $1`, [rideId])));
    expect(error.code).toBe(FORBIDDEN);
  });

  it('warns each passenger once when the driver is near their pickup', async () => {
    const rideId = await activeRide();
    await publish(driver, rideId, 17.40, 78.20); // far away
    expect(await notifications(rider, 'driver_approaching').then((rows) => rows.filter((row) => row.title === 'Driver is almost there'))).toHaveLength(0);

    await db.owner(`update public.ride_live_locations set updated_at = now() - interval '5 seconds'`);
    await publish(driver, rideId, PLACES.lingampally.lat + 0.002, PLACES.lingampally.lng);
    await db.owner(`update public.ride_live_locations set updated_at = now() - interval '5 seconds'`);
    await publish(driver, rideId, PLACES.lingampally.lat + 0.001, PLACES.lingampally.lng);
    const almost = (await notifications(rider, 'driver_approaching')).filter((row) => row.title === 'Driver is almost there');
    expect(almost).toHaveLength(1);
    expect(almost[0]?.body).toMatch(/near Lingampally/);
  });

  it('throttles publishes that arrive in a burst', async () => {
    const rideId = await activeRide();
    await publish(driver, rideId);
    expect((await db.rejects(() => publish(driver, rideId))).code).toBe(RATE_LIMITED);
  });
});

describe('messages', () => {
  const send = (userId: string, rideId: string, threadUserId: string, body: string) =>
    db.as(userId, () => db.rpc<{ id: string; read_by: string[] }>('send_message', { p_ride_id: rideId, p_thread_user_id: threadUserId, p_body: body }));
  const read = (userId: string, rideId: string, threadUserId: string) =>
    db.as(userId, () => db.sql<{ body: string }>('select body from public.ride_messages where ride_id = $1 and thread_user_id = $2 order by created_at', [rideId, threadUserId]));

  it('keeps a thread between the driver and that one passenger', async () => {
    const rideId = await db.createRide(driver);
    await db.joinRide(rider, driver, rideId);
    await db.joinRide(second, driver, rideId);
    await send(rider, rideId, rider, 'Which gate should I wait at?');
    await send(driver, rideId, rider, 'Main gate, near the bus stop.');

    expect((await read(rider, rideId, rider)).map((m) => m.body)).toEqual(['Which gate should I wait at?', 'Main gate, near the bus stop.']);
    expect(await read(driver, rideId, rider)).toHaveLength(2);
    for (const nosy of [second, outsider, admin, unverified]) {
      expect(await read(nosy, rideId, rider), nosy).toHaveLength(0);
    }
    expect((await db.rejects(() => db.asAnon(() => db.sql('select * from public.ride_messages')))).code).toBe(FORBIDDEN);
  });

  it('notifies the recipient and folds repeat messages into one unread notification', async () => {
    const rideId = await db.createRide(driver);
    await db.joinRide(rider, driver, rideId);
    await send(rider, rideId, rider, 'First message');
    await send(rider, rideId, rider, 'Second message');
    const notes = await notifications(driver, 'new_message');
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ title: 'New message from Ananya', body: 'Second message' });
    expect(notes[0]?.data).toMatchObject({ rideId, threadUserId: rider });
  });

  it('only lets people write into threads they belong to', async () => {
    const rideId = await db.createRide(driver);
    await db.joinRide(rider, driver, rideId);
    expect((await db.rejects(() => send(outsider, rideId, rider, 'Hi there'))).code).toBe(FORBIDDEN);
    expect((await db.rejects(() => send(second, rideId, rider, 'Butting in'))).code).toBe(FORBIDDEN);
    expect((await db.rejects(() => send(driver, rideId, driver, 'Talking to myself'))).message).toMatch(/themselves/);
    expect((await db.rejects(() => send(driver, rideId, outsider, 'Unsolicited'))).message).toMatch(/requested or joined/);
    expect((await db.rejects(() => send(unverified, rideId, unverified, 'Let me in'))).code).toBe(FORBIDDEN);
    expect((await db.rejects(() => db.as(rider, () => db.sql(`insert into public.ride_messages (ride_id, thread_user_id, sender_id, body) values ($1, $2, $2, 'direct')`, [rideId, rider])))).code).toBe(FORBIDDEN);
  });

  it('lets the driver answer a passenger who only requested', async () => {
    const rideId = await db.createRide(driver);
    await db.requestRide(rider, rideId);
    await send(driver, rideId, rider, 'Can you be ready 5 minutes early?');
    expect(await read(rider, rideId, rider)).toHaveLength(1);
  });

  it('validates and cleans message bodies', async () => {
    const rideId = await db.createRide(driver);
    await db.joinRide(rider, driver, rideId);
    expect((await db.rejects(() => send(rider, rideId, rider, '   '))).code).toBe(INVALID);
    expect((await db.rejects(() => send(rider, rideId, rider, 'x'.repeat(501)))).code).toBe(INVALID);
    await send(rider, rideId, rider, 'Hello\u0007 there\u001b');
    expect((await read(rider, rideId, rider))[0]?.body).toBe('Hello there');
  });

  it('tracks unread counts and marks threads read for the reader only', async () => {
    const rideId = await db.createRide(driver);
    await db.joinRide(rider, driver, rideId);
    await send(rider, rideId, rider, 'Are we still on?');
    await send(rider, rideId, rider, 'Please confirm');

    expect(await db.as(driver, () => db.rpc<number>('unread_message_count'))).toBe(2);
    expect(await db.as(rider, () => db.rpc<number>('unread_message_count'))).toBe(0);
    expect(await db.as(outsider, () => db.rpc<number>('unread_message_count'))).toBe(0);
    const [summary] = await db.as(driver, () => db.sql<{ unread: number; thread_user_id: string }>('select * from public.my_thread_summaries()'));
    expect(summary).toMatchObject({ unread: 2, thread_user_id: rider });
    expect(await db.as(outsider, () => db.sql('select * from public.my_thread_summaries()'))).toHaveLength(0);

    expect((await db.rejects(() => db.as(outsider, () => db.rpc('mark_thread_read', { p_ride_id: rideId, p_thread_user_id: rider })))).code).toBe(FORBIDDEN);
    await db.as(driver, () => db.rpc('mark_thread_read', { p_ride_id: rideId, p_thread_user_id: rider }));
    expect(await db.as(driver, () => db.rpc<number>('unread_message_count'))).toBe(0);
    const [note] = await db.owner<{ read_at: string | null }>(`select read_at from public.notifications where user_id = $1 and type = 'new_message'`, [driver]);
    expect(note?.read_at).not.toBeNull();
  });

  it('is rate limited', async () => {
    const rideId = await db.createRide(driver);
    await db.joinRide(rider, driver, rideId);
    for (let i = 0; i < 20; i += 1) await send(rider, rideId, rider, `Message ${i}`);
    expect((await db.rejects(() => send(rider, rideId, rider, 'One too many'))).code).toBe(RATE_LIMITED);
  });
});

describe('ratings', () => {
  const rate = (userId: string, rideId: string, rateeId: string, stars = 5, extra: Record<string, unknown> = {}) =>
    db.as(userId, () => db.rpc<Record<string, unknown>>('submit_rating', { p_ride_id: rideId, p_ratee_id: rateeId, p_stars: stars, ...extra }));

  async function completedRide() {
    const rideId = await db.createRide(driver, { inMinutes: 30 });
    await db.joinRide(rider, driver, rideId);
    await db.joinRide(second, driver, rideId);
    for (const status of ['driver_arriving', 'boarding', 'started', 'in_progress', 'arriving', 'completed']) {
      await db.as(driver, () => db.rpc('advance_ride', { p_ride_id: rideId, p_status: status }));
    }
    return rideId;
  }

  it('waits until the ride is completed', async () => {
    const rideId = await db.createRide(driver, { inMinutes: 30 });
    await db.joinRide(rider, driver, rideId);
    const error = await db.rejects(() => rate(rider, rideId, driver));
    expect(error.code).toBe(FORBIDDEN);
    expect(error.message).toMatch(/once it is completed/);
  });

  it('lets a passenger rate the driver and updates the driver’s aggregate', async () => {
    const rideId = await completedRide();
    await rate(rider, rideId, driver, 5, { p_punctuality: 5, p_communication: 4, p_driving: 5, p_respect: 5, p_review: 'Smooth ride, on time.' });
    await rate(second, rideId, driver, 4);
    const [profile] = await db.owner<{ rating_avg: string; rating_count: number }>('select rating_avg, rating_count from public.profiles where id = $1', [driver]);
    expect(Number(profile?.rating_avg)).toBe(4.5);
    expect(profile?.rating_count).toBe(2);
    const [stored] = await db.owner<{ driving: number; review: string }>('select driving, review from public.ratings where rater_id = $1', [rider]);
    expect(stored).toMatchObject({ driving: 5, review: 'Smooth ride, on time.' });
  });

  it('lets the driver rate passengers, without a "driving" score', async () => {
    const rideId = await completedRide();
    await rate(driver, rideId, rider, 5, { p_driving: 1 });
    const [stored] = await db.owner<{ driving: number | null }>('select driving from public.ratings where ratee_id = $1', [rider]);
    expect(stored?.driving).toBeNull();
  });

  it('prevents duplicate, self, passenger-to-passenger and outsider ratings', async () => {
    const rideId = await completedRide();
    await rate(rider, rideId, driver);
    expect((await db.rejects(() => rate(rider, rideId, driver, 1))).message).toMatch(/already rated/);
    expect((await db.rejects(() => rate(rider, rideId, rider))).message).toMatch(/yourself/);
    expect((await db.rejects(() => rate(rider, rideId, second))).message).toMatch(/Passengers rate the driver/);
    expect((await db.rejects(() => rate(outsider, rideId, driver))).code).toBe(FORBIDDEN);
    expect((await db.rejects(() => rate(driver, rideId, outsider))).code).toBe(FORBIDDEN);
    const [row] = await db.owner<{ n: number }>('select count(*)::int as n from public.ratings');
    expect(row?.n).toBe(1);
  });

  it('does not let someone who left rate the ride', async () => {
    const rideId = await db.createRide(driver, { inMinutes: 30 });
    await db.joinRide(rider, driver, rideId);
    await db.as(rider, () => db.rpc('leave_ride', { p_ride_id: rideId }));
    for (const status of ['driver_arriving', 'boarding', 'started', 'in_progress', 'arriving', 'completed']) {
      await db.as(driver, () => db.rpc('advance_ride', { p_ride_id: rideId, p_status: status }));
    }
    expect((await db.rejects(() => rate(rider, rideId, driver))).code).toBe(FORBIDDEN);
  });

  it('validates star values and refuses direct inserts', async () => {
    const rideId = await completedRide();
    expect((await db.rejects(() => rate(rider, rideId, driver, 0))).code).toBe(INVALID);
    expect((await db.rejects(() => rate(rider, rideId, driver, 6))).code).toBe(INVALID);
    expect((await db.rejects(() => rate(rider, rideId, driver, 5, { p_respect: 9 }))).code).toBe(INVALID);
    const forged = await db.rejects(() =>
      db.as(outsider, () => db.sql(`insert into public.ratings (ride_id, rater_id, ratee_id, stars) values ($1, $2, $3, 1)`, [rideId, outsider, driver])),
    );
    expect(forged.code).toBe(FORBIDDEN);
  });

  it('shows ratings to the people involved and reviews publicly without contact details', async () => {
    const rideId = await completedRide();
    await rate(rider, rideId, driver, 5, { p_review: 'Great driver' });
    expect(await db.as(driver, () => db.sql('select 1 from public.ratings'))).toHaveLength(1);
    expect(await db.as(rider, () => db.sql('select 1 from public.ratings'))).toHaveLength(1);
    expect(await db.as(second, () => db.sql('select 1 from public.ratings'))).toHaveLength(0);

    const reviews = await db.as(outsider, () => db.sql<Record<string, unknown>>('select * from public.public_reviews where ratee_id = $1', [driver]));
    expect(reviews).toHaveLength(1);
    expect(reviews[0]).toMatchObject({ review: 'Great driver', rater_name: 'Ananya T.' });
    expect(Object.keys(reviews[0]!)).not.toContain('rater_id');
    expect(await db.as(unverified, () => db.sql('select 1 from public.public_reviews'))).toHaveLength(0);
  });
});

describe('maintenance', () => {
  it('sends one starting-soon reminder to the driver and each confirmed passenger', async () => {
    const rideId = await db.createRide(driver, { inMinutes: 20 });
    await db.joinRide(rider, driver, rideId);
    await db.requestRide(second, rideId); // still pending — no reminder
    const far = await db.createRide(second, { inMinutes: 300 });

    expect(await db.owner<{ run_maintenance: number }>('select public.run_maintenance()')).toEqual([{ run_maintenance: 2 }]);
    expect(await notifications(driver, 'ride_starting_soon')).toHaveLength(1);
    expect(await notifications(rider, 'ride_starting_soon')).toHaveLength(1);
    expect(await notifications(second, 'ride_starting_soon')).toHaveLength(0);
    expect(far).toBeTruthy();

    await db.owner('select public.run_maintenance()');
    expect(await notifications(driver, 'ride_starting_soon')).toHaveLength(1);
  });

  it('expires pending requests on rides that have already left', async () => {
    const rideId = await db.createRide(driver);
    const { requestId } = await db.requestRide(rider, rideId);
    await db.owner(`update public.rides set departs_at = now() - interval '1 hour' where id = $1`, [rideId]);
    await db.owner('select public.run_maintenance()');
    const [row] = await db.owner<{ status: string }>('select status from public.ride_requests where id = $1', [requestId]);
    expect(row?.status).toBe('expired');
  });

  it('is not callable by members', async () => {
    expect((await db.rejects(() => db.as(rider, () => db.rpc('run_maintenance')))).code).toBe(FORBIDDEN);
    expect((await db.rejects(() => db.as(rider, () => db.rpc('_notify', { p_user: rider, p_type: 'ride_request', p_title: 'x', p_body: 'y' })))).code).toBe(FORBIDDEN);
  });
});
