// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PLACES, TestDb } from './harness';

/**
 * Row Level Security, column grants and function authorisation, run against the real migrations.
 * The rule of thumb being verified: a signed-in member can only ever see or change what the
 * policies allow, no matter what SQL they send.
 */

const PERMISSION_DENIED = '42501';

let db: TestDb;
let driver: string;
let rider: string;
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
  outsider = await db.createUser('Meera');
  unverified = await db.createUser('Naveen', { email: 'naveen@example.com' });
  admin = await db.createUser('Admin');
  await db.makeAdmin(admin);
});

describe('sign-up trigger', () => {
  it('creates a profile, a pending verification and default preferences', async () => {
    const id = await db.createUser('Rahul', { confirm: false, phone: '98765 43210', fullName: 'Rahul Verma' });
    const [profile] = await db.owner<{ full_name: string; phone: string; verification_status: string; role: string }>(
      'select full_name, phone, verification_status, role from public.profiles where id = $1',
      [id],
    );
    expect(profile).toMatchObject({ full_name: 'Rahul Verma', phone: '98765 43210', verification_status: 'pending', role: 'student' });
    const [verification] = await db.owner<{ status: string; is_campus_email: boolean; method: string }>(
      'select status, is_campus_email, method from public.campus_verifications where user_id = $1',
      [id],
    );
    expect(verification).toMatchObject({ status: 'pending', is_campus_email: true, method: 'campus_email' });
    const prefs = await db.owner('select 1 from public.user_preferences where user_id = $1', [id]);
    expect(prefs).toHaveLength(1);
  });

  it('never lets a member sign up as admin through metadata', async () => {
    const id = await db.createUser('Sneaky', { role: 'admin' });
    const [profile] = await db.owner<{ role: string }>('select role from public.profiles where id = $1', [id]);
    expect(profile?.role).toBe('student');
  });

  it('verifies a campus address only once the inbox is confirmed, and tells the member', async () => {
    const id = await db.createUser('Rahul', { confirm: false });
    let [profile] = await db.owner<{ verification_status: string }>('select verification_status from public.profiles where id = $1', [id]);
    expect(profile?.verification_status).toBe('pending');

    await db.owner('update auth.users set email_confirmed_at = now() where id = $1', [id]);
    [profile] = await db.owner('select verification_status from public.profiles where id = $1', [id]);
    expect(profile?.verification_status).toBe('verified');
    const notes = await db.owner('select 1 from public.notifications where user_id = $1 and type = $2', [id, 'verification_update']);
    expect(notes).toHaveLength(1);
  });

  it('never silently verifies a non-campus address', async () => {
    const [profile] = await db.owner<{ verification_status: string }>('select verification_status from public.profiles where id = $1', [unverified]);
    expect(profile?.verification_status).toBe('pending');
    const [verification] = await db.owner<{ is_campus_email: boolean; method: string }>(
      'select is_campus_email, method from public.campus_verifications where user_id = $1',
      [unverified],
    );
    expect(verification).toMatchObject({ is_campus_email: false, method: 'manual_review' });
  });

  it('drops an invalid phone number instead of failing the sign-up', async () => {
    const id = await db.createUser('Rahul', { phone: 'not-a-number' });
    const [profile] = await db.owner<{ phone: string | null }>('select phone from public.profiles where id = $1', [id]);
    expect(profile?.phone).toBeNull();
  });
});

describe('profiles', () => {
  it('lets a member read only their own private profile row', async () => {
    const rows = await db.as(rider, () => db.sql<{ id: string }>('select id from public.profiles'));
    expect(rows.map((row) => row.id)).toEqual([rider]);
  });

  it('lets an administrator read every profile', async () => {
    const rows = await db.as(admin, () => db.sql('select id from public.profiles'));
    expect(rows).toHaveLength(5);
  });

  it.each([
    ['role', `update public.profiles set role = 'admin' where id = $1`],
    ['verification', `update public.profiles set verification_status = 'verified' where id = $1`],
    ['account status', `update public.profiles set account_status = 'active' where id = $1`],
    ['rating', `update public.profiles set rating_avg = 5 where id = $1`],
    ['email', `update public.profiles set email = 'x@y.z' where id = $1`],
  ])('refuses to let a member change their own %s', async (_label, statement) => {
    const error = await db.rejects(() => db.as(unverified, () => db.sql(statement, [unverified])));
    expect(error.code).toBe(PERMISSION_DENIED);
  });

  it('allows editing the ordinary profile fields', async () => {
    await db.as(rider, () =>
      db.sql(`update public.profiles set bio = 'CSE, 3rd year', department = 'CSE', year = 3, gender = 'female' where id = $1`, [rider]),
    );
    const [row] = await db.owner<{ bio: string; year: number }>('select bio, year from public.profiles where id = $1', [rider]);
    expect(row).toMatchObject({ bio: 'CSE, 3rd year', year: 3 });
  });

  it("silently ignores an attempt to edit someone else's profile", async () => {
    const updated = await db.as(rider, () => db.sql(`update public.profiles set bio = 'hacked' where id = $1 returning id`, [driver]));
    expect(updated).toHaveLength(0);
  });

  it('rejects out-of-range values with a database constraint', async () => {
    const error = await db.rejects(() => db.as(rider, () => db.sql(`update public.profiles set year = 9 where id = $1`, [rider])));
    expect(error.code).toBe('23514');
  });

  it('exposes verified members through public_profiles, without contact details', async () => {
    const rows = await db.as(rider, () => db.sql<Record<string, unknown>>('select * from public.public_profiles where id = $1', [driver]));
    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0]!)).not.toContain('email');
    expect(Object.keys(rows[0]!)).not.toContain('phone');
    expect(Object.keys(rows[0]!)).not.toContain('account_status');
  });

  it('shows an unverified member nobody but themselves', async () => {
    const rows = await db.as(unverified, () => db.sql<{ id: string }>('select id from public.public_profiles'));
    expect(rows.map((row) => row.id)).toEqual([unverified]);
  });

  it('honours the "hide my department" preference', async () => {
    await db.owner(`update public.profiles set department = 'ECE' where id = $1`, [driver]);
    await db.as(driver, () => db.sql(`update public.user_preferences set show_department = false where user_id = $1`, [driver]));
    const [row] = await db.as(rider, () => db.sql<{ department: string | null }>('select department from public.public_profiles where id = $1', [driver]));
    expect(row?.department).toBeNull();
  });

  it('does not let a member change their own verification record', async () => {
    const error = await db.rejects(() =>
      db.as(unverified, () => db.sql(`update public.campus_verifications set status = 'verified' where user_id = $1`, [unverified])),
    );
    expect(error.code).toBe(PERMISSION_DENIED);
  });
});

describe('anonymous visitors', () => {
  it('cannot read profiles or rides', async () => {
    expect((await db.rejects(() => db.asAnon(() => db.sql('select * from public.profiles')))).code).toBe(PERMISSION_DENIED);
    expect((await db.rejects(() => db.asAnon(() => db.sql('select * from public.rides')))).code).toBe(PERMISSION_DENIED);
    expect((await db.rejects(() => db.asAnon(() => db.sql('select * from public.ride_messages')))).code).toBe(PERMISSION_DENIED);
  });

  it('can read the list of campus domains, nothing more', async () => {
    const rows = await db.asAnon(() => db.sql<{ domain: string }>('select domain from public.allowed_email_domains order by domain'));
    expect(rows.map((row) => row.domain)).toEqual(['vnrvjiet.ac.in', 'vnrvjiet.in']);
    const error = await db.rejects(() => db.asAnon(() => db.sql(`insert into public.allowed_email_domains values ('evil.example')`)));
    expect(error.code).toBe(PERMISSION_DENIED);
  });

  it('cannot call member functions', async () => {
    const error = await db.rejects(() => db.asAnon(() => db.rpc('create_ride', { p_ride: {}, p_stops: [], p_departures: [] })));
    expect(error.code).toBe(PERMISSION_DENIED);
    const unread = await db.rejects(() => db.asAnon(() => db.rpc('unread_message_count')));
    expect(unread.code).toBe(PERMISSION_DENIED);
  });

  it('can see anonymous aggregate route statistics', async () => {
    await db.createRide(driver);
    const routes = await db.asAnon(() =>
      db.sql<Record<string, unknown>>('select * from public.popular_routes()'),
    );
    expect(routes).toHaveLength(1);
    expect(routes[0]).toMatchObject({ origin_name: PLACES.nallagandla.name, destination_name: PLACES.campus.name, rides_count: 1, upcoming_rides: 1 });
    expect(routes[0]!.via).toEqual([PLACES.lingampally.name]);
    // Aggregates only — no driver identity.
    expect(Object.keys(routes[0]!).some((key) => /driver|user|email|name$/.test(key) && !/origin|destination/.test(key))).toBe(false);
  });
});

describe('rides: visibility and direct writes', () => {
  it('shows scheduled rides to verified members only', async () => {
    const rideId = await db.createRide(driver);
    const seenByRider = await db.as(rider, () => db.sql('select id from public.rides where id = $1', [rideId]));
    const seenByUnverified = await db.as(unverified, () => db.sql('select id from public.rides where id = $1', [rideId]));
    expect(seenByRider).toHaveLength(1);
    expect(seenByUnverified).toHaveLength(0);
  });

  it('hides stops together with their ride', async () => {
    const rideId = await db.createRide(driver);
    expect(await db.as(rider, () => db.sql('select 1 from public.ride_stops where ride_id = $1', [rideId]))).toHaveLength(3);
    expect(await db.as(unverified, () => db.sql('select 1 from public.ride_stops where ride_id = $1', [rideId]))).toHaveLength(0);
  });

  it('does not allow clients to insert or delete rides directly', async () => {
    const insert = await db.rejects(() =>
      db.as(driver, () =>
        db.sql(
          `insert into public.rides (driver_id, origin_name, origin_lat, origin_lng, destination_name, destination_lat, destination_lng,
             departs_at, duration_min, distance_km, seats_total, vehicle_type, vehicle_label)
           values ($1, 'A', 17.4, 78.3, 'B', 17.5, 78.4, now() + interval '1 day', 30, 10, 3, 'car', 'Car')`,
          [driver],
        ),
      ),
    );
    expect(insert.code).toBe(PERMISSION_DENIED);
    const rideId = await db.createRide(driver);
    expect((await db.rejects(() => db.as(driver, () => db.sql('delete from public.rides where id = $1', [rideId])))).code).toBe(PERMISSION_DENIED);
  });

  it('lets a driver edit harmless fields but never status, seats or ownership', async () => {
    const rideId = await db.createRide(driver);
    await db.as(driver, () => db.sql(`update public.rides set notes = 'Updated note', auto_accept = true where id = $1`, [rideId]));
    expect((await db.rideRow(rideId)).notes).toBe('Updated note');

    for (const column of ["status = 'completed'", 'seats_taken = 2', 'seats_total = 6', `driver_id = '${rider}'`, 'departs_at = now()', 'is_demo = true']) {
      const error = await db.rejects(() => db.as(driver, () => db.sql(`update public.rides set ${column} where id = $1`, [rideId])));
      expect(error.code, column).toBe(PERMISSION_DENIED);
    }
  });

  it("ignores edits to someone else's ride", async () => {
    const rideId = await db.createRide(driver);
    const updated = await db.as(rider, () => db.sql(`update public.rides set notes = 'mine now' where id = $1 returning id`, [rideId]));
    expect(updated).toHaveLength(0);
    expect((await db.rideRow(rideId)).notes).toBe('Meet at the gate');
  });

  it('stops edits once the ride is no longer scheduled', async () => {
    const rideId = await db.createRide(driver, { inMinutes: 30 });
    await db.as(driver, () => db.rpc('advance_ride', { p_ride_id: rideId, p_status: 'driver_arriving' }));
    const updated = await db.as(driver, () => db.sql(`update public.rides set notes = 'late edit' where id = $1 returning id`, [rideId]));
    expect(updated).toHaveLength(0);
  });

  it('keeps a cancelled ride away from people who are not part of it', async () => {
    const rideId = await db.createRide(driver);
    const passenger = rider;
    await db.joinRide(passenger, driver, rideId);
    await db.as(driver, () => db.rpc('cancel_ride', { p_ride_id: rideId, p_scope: 'single', p_reason: 'Car trouble' }));

    expect(await db.as(outsider, () => db.sql('select 1 from public.rides where id = $1', [rideId]))).toHaveLength(0);
    expect(await db.as(driver, () => db.sql('select 1 from public.rides where id = $1', [rideId]))).toHaveLength(1);
    expect(await db.as(passenger, () => db.sql('select 1 from public.rides where id = $1', [rideId]))).toHaveLength(1);
    expect(await db.as(admin, () => db.sql('select 1 from public.rides where id = $1', [rideId]))).toHaveLength(1);
  });
});

describe('requests and passengers', () => {
  it('shows a request only to its passenger, the ride driver and administrators', async () => {
    const rideId = await db.createRide(driver);
    const { requestId } = await db.requestRide(rider, rideId);
    const visibleTo = async (userId: string) => (await db.as(userId, () => db.sql('select id from public.ride_requests where id = $1', [requestId]))).length;
    expect(await visibleTo(rider)).toBe(1);
    expect(await visibleTo(driver)).toBe(1);
    expect(await visibleTo(admin)).toBe(1);
    expect(await visibleTo(outsider)).toBe(0);
  });

  it('refuses direct writes to requests and passengers', async () => {
    const rideId = await db.createRide(driver);
    const { requestId } = await db.requestRide(rider, rideId);
    expect(
      (await db.rejects(() => db.as(rider, () => db.sql(`update public.ride_requests set status = 'accepted' where id = $1`, [requestId])))).code,
    ).toBe(PERMISSION_DENIED);
    expect(
      (
        await db.rejects(() =>
          db.as(outsider, () =>
            db.sql(
              `insert into public.ride_passengers (ride_id, passenger_id, seats, pickup_name, pickup_lat, pickup_lng, dropoff_name, dropoff_lat, dropoff_lng)
               values ($1, $2, 1, 'x', 1, 1, 'y', 1, 1)`,
              [rideId, outsider],
            ),
          ),
        )
      ).code,
    ).toBe(PERMISSION_DENIED);
  });

  it('lets confirmed passengers see who else is on the ride, and nobody else', async () => {
    const rideId = await db.createRide(driver);
    const second = await db.createUser('Isha');
    await db.joinRide(rider, driver, rideId);
    await db.joinRide(second, driver, rideId);
    const fellow = await db.as(rider, () => db.sql<{ passenger_id: string }>('select passenger_id from public.ride_passengers where ride_id = $1', [rideId]));
    expect(fellow.map((row) => row.passenger_id).sort()).toEqual([rider, second].sort());
    expect(await db.as(outsider, () => db.sql('select 1 from public.ride_passengers where ride_id = $1', [rideId]))).toHaveLength(0);
  });
});

describe('notifications', () => {
  it('are visible only to their owner', async () => {
    const rideId = await db.createRide(driver);
    await db.requestRide(rider, rideId);
    expect(await db.as(driver, () => db.sql(`select 1 from public.notifications where type = 'ride_request'`))).toHaveLength(1);
    expect(await db.as(outsider, () => db.sql(`select 1 from public.notifications where type = 'ride_request'`))).toHaveLength(0);
    expect(await db.as(admin, () => db.sql(`select 1 from public.notifications where type = 'ride_request'`))).toHaveLength(0);
  });

  it('can be marked read, but not rewritten or forged', async () => {
    const rideId = await db.createRide(driver);
    await db.requestRide(rider, rideId);
    const [note] = await db.as(driver, () => db.sql<{ id: string }>(`select id from public.notifications where type = 'ride_request'`));
    await db.as(driver, () => db.sql('update public.notifications set read_at = now() where id = $1', [note!.id]));
    const [after] = await db.owner<{ read_at: string | null }>('select read_at from public.notifications where id = $1', [note!.id]);
    expect(after?.read_at).not.toBeNull();

    expect((await db.rejects(() => db.as(driver, () => db.sql(`update public.notifications set title = 'You won!' where id = $1`, [note!.id])))).code).toBe(PERMISSION_DENIED);
    expect(
      (await db.rejects(() => db.as(driver, () => db.sql(`insert into public.notifications (user_id, type, title, body) values ($1, 'ride_request', 'x', 'y')`, [rider])))).code,
    ).toBe(PERMISSION_DENIED);
  });
});

describe('private safety data', () => {
  it('keeps emergency contacts and saved places strictly personal', async () => {
    await db.as(rider, () =>
      db.sql(`insert into public.emergency_contacts (user_id, name, phone, relationship) values ($1, 'Mum', '98765 43210', 'Parent')`, [rider]),
    );
    await db.as(rider, () => db.sql(`insert into public.saved_places (user_id, label, name, lat, lng) values ($1, 'Home', 'Nallagandla', 17.46, 78.3)`, [rider]));

    for (const other of [driver, admin]) {
      expect(await db.as(other, () => db.sql('select 1 from public.emergency_contacts'))).toHaveLength(0);
      expect(await db.as(other, () => db.sql('select 1 from public.saved_places'))).toHaveLength(0);
    }
    const planted = await db.rejects(() =>
      db.as(driver, () => db.sql(`insert into public.emergency_contacts (user_id, name, phone, relationship) values ($1, 'Eve', '98765 43211', 'Friend')`, [rider])),
    );
    expect(planted.code).toBe(PERMISSION_DENIED);
  });

  it('caps emergency contacts at three and makes the first one primary', async () => {
    const add = (name: string) =>
      db.as(rider, () => db.sql(`insert into public.emergency_contacts (user_id, name, phone, relationship) values ($1, $2, '98765 43210', 'Friend')`, [rider, name]));
    await add('One');
    await add('Two');
    await add('Three');
    const error = await db.rejects(() => add('Four'));
    expect(error.message).toMatch(/up to 3/);
    const [first] = await db.owner<{ is_primary: boolean }>(`select is_primary from public.emergency_contacts where name = 'One'`);
    expect(first?.is_primary).toBe(true);
  });
});

describe('reports', () => {
  const file = (reporter: string, target: string, category = 'harassment') =>
    db.as(reporter, () =>
      db.sql(`insert into public.reports (reporter_id, target_user_id, category, details) values ($1, $2, $3, 'They kept messaging me after I asked them to stop.') returning id`, [reporter, target, category]),
    );

  it('lets a member report someone and tells administrators', async () => {
    await file(rider, driver);
    const alerts = await db.as(admin, () => db.sql(`select 1 from public.notifications where type = 'report_update'`));
    expect(alerts).toHaveLength(1);
  });

  it('shows a report to its author and administrators — not to the person reported', async () => {
    await file(rider, driver);
    expect(await db.as(rider, () => db.sql('select 1 from public.reports'))).toHaveLength(1);
    expect(await db.as(admin, () => db.sql('select 1 from public.reports'))).toHaveLength(1);
    expect(await db.as(driver, () => db.sql('select 1 from public.reports'))).toHaveLength(0);
    expect(await db.as(outsider, () => db.sql('select 1 from public.reports'))).toHaveLength(0);
  });

  it('cannot be filed in somebody else’s name, or pre-resolved', async () => {
    const forged = await db.rejects(() => file(rider, driver).then(() => db.as(rider, () => db.sql(`insert into public.reports (reporter_id, target_user_id, category, details) values ($1, $2, 'other', 'Pretending to be someone else')`, [driver, outsider]))));
    expect(forged.code).toBe(PERMISSION_DENIED);
    const resolved = await db.rejects(() =>
      db.as(rider, () => db.sql(`insert into public.reports (reporter_id, target_user_id, category, details, status) values ($1, $2, 'other', 'Trying to mark this resolved', 'resolved')`, [rider, driver])),
    );
    expect(resolved.code).toBe(PERMISSION_DENIED);
  });

  it('needs a subject and real details', async () => {
    const noSubject = await db.rejects(() =>
      db.as(rider, () => db.sql(`insert into public.reports (reporter_id, category, details) values ($1, 'other', 'Something happened but I will not say what')`, [rider])),
    );
    expect(noSubject.code).toBe(PERMISSION_DENIED);
    const self = await db.rejects(() =>
      db.as(rider, () => db.sql(`insert into public.reports (reporter_id, target_user_id, category, details) values ($1, $1, 'other', 'Reporting myself for no reason')`, [rider])),
    );
    expect(self.code).toBe(PERMISSION_DENIED);
    const short = await db.rejects(() => db.as(rider, () => db.sql(`insert into public.reports (reporter_id, target_user_id, category, details) values ($1, $2, 'other', 'bad')`, [rider, driver])));
    expect(short.code).toBe('23514');
  });

  it('is rate limited per reporter', async () => {
    for (let i = 0; i < 5; i += 1) await file(rider, driver);
    const error = await db.rejects(() => file(rider, driver));
    expect(error.code).toBe('53400');
    expect(error.message).toMatch(/too quickly/);
  });
});

describe('administration', () => {
  it('rejects every admin function for ordinary members', async () => {
    const calls: Array<[string, Record<string, unknown>]> = [
      ['admin_set_verification', { p_user_id: unverified, p_status: 'verified' }],
      ['admin_set_account_status', { p_user_id: rider, p_status: 'suspended' }],
      ['admin_resolve_report', { p_report_id: '00000000-0000-0000-0000-000000000000', p_status: 'dismissed', p_note: 'nope' }],
      ['admin_analytics_facts', {}],
    ];
    for (const [fn, args] of calls) {
      const error = await db.rejects(() => db.as(driver, () => db.rpc(fn, args)));
      expect(error.code, fn).toBe(PERMISSION_DENIED);
    }
    const [row] = await db.owner<{ verification_status: string }>('select verification_status from public.profiles where id = $1', [unverified]);
    expect(row?.verification_status).toBe('pending');
  });

  it('lets an administrator verify, and notifies the member', async () => {
    await db.as(admin, () => db.rpc('admin_set_verification', { p_user_id: unverified, p_status: 'verified' }));
    const [row] = await db.owner<{ verification_status: string }>('select verification_status from public.profiles where id = $1', [unverified]);
    expect(row?.verification_status).toBe('verified');
    expect(await db.owner(`select 1 from public.notifications where user_id = $1 and title = 'Campus account verified'`, [unverified])).toHaveLength(1);
    expect(await db.owner(`select 1 from public.audit_log where action = 'verification.verified' and actor_id = $1`, [admin])).toHaveLength(1);
  });

  it('requires a reason to reject', async () => {
    const error = await db.rejects(() => db.as(admin, () => db.rpc('admin_set_verification', { p_user_id: unverified, p_status: 'rejected' })));
    expect(error.code).toBe('P0001');
    await db.as(admin, () => db.rpc('admin_set_verification', { p_user_id: unverified, p_status: 'rejected', p_reason: 'ID photo is unreadable' }));
    const [v] = await db.owner<{ status: string; rejection_reason: string }>('select status, rejection_reason from public.campus_verifications where user_id = $1', [unverified]);
    expect(v).toMatchObject({ status: 'rejected', rejection_reason: 'ID photo is unreadable' });
  });

  it('suspends a member and unwinds their rides and bookings', async () => {
    const hosted = await db.createRide(driver);
    const other = await db.createUser('Isha');
    const bookedElsewhere = await db.createRide(other, { inMinutes: 400 });
    await db.joinRide(rider, driver, hosted);
    await db.joinRide(driver, other, bookedElsewhere);

    await db.as(admin, () => db.rpc('admin_set_account_status', { p_user_id: driver, p_status: 'suspended', p_reason: 'Repeated reports' }));

    expect((await db.rideRow(hosted)).status).toBe('cancelled');
    const [passenger] = await db.owner<{ status: string }>('select status from public.ride_passengers where ride_id = $1 and passenger_id = $2', [hosted, rider]);
    expect(passenger?.status).toBe('cancelled');
    expect(await db.owner(`select 1 from public.notifications where user_id = $1 and type = 'ride_cancelled'`, [rider])).toHaveLength(1);
    const [seat] = await db.owner<{ status: string }>('select status from public.ride_passengers where ride_id = $1 and passenger_id = $2', [bookedElsewhere, driver]);
    expect(seat?.status).toBe('cancelled');
    expect((await db.rideRow(bookedElsewhere)).seats_taken).toBe(0);
  });

  it('shuts a suspended member out of every function', async () => {
    await db.as(admin, () => db.rpc('admin_set_account_status', { p_user_id: rider, p_status: 'suspended' }));
    const error = await db.rejects(() => db.as(rider, () => db.rpc('submit_manual_review', { p_student_id_ref: '21071A0501' })));
    expect(error.code).toBe(PERMISSION_DENIED);
    expect(error.message).toMatch(/suspended/);
    // They can still read their own profile — the app needs it to explain why they are locked out.
    const own = await db.as(rider, () => db.sql<{ id: string; account_status: string }>('select id, account_status from public.profiles'));
    expect(own).toEqual([{ id: rider, account_status: 'suspended' }]);
    const rideId = await db.createRide(driver);
    expect(await db.as(rider, () => db.sql('select 1 from public.rides where id = $1', [rideId]))).toHaveLength(0);
  });

  it('protects administrators and the acting admin from suspension', async () => {
    const other = await db.createUser('Backup');
    await db.makeAdmin(other);
    expect((await db.rejects(() => db.as(admin, () => db.rpc('admin_set_account_status', { p_user_id: other, p_status: 'suspended' })))).code).toBe('P0001');
    expect((await db.rejects(() => db.as(admin, () => db.rpc('admin_set_account_status', { p_user_id: admin, p_status: 'suspended' })))).code).toBe('P0001');
  });

  it('resolves reports with an audit trail and tells the reporter', async () => {
    const [report] = await db.as(rider, () =>
      db.sql<{ id: string }>(`insert into public.reports (reporter_id, target_user_id, category, details) values ($1, $2, 'no_show', 'The driver never arrived at the pickup point.') returning id`, [rider, driver]),
    );
    const noNote = await db.rejects(() => db.as(admin, () => db.rpc('admin_resolve_report', { p_report_id: report!.id, p_status: 'resolved' })));
    expect(noNote.code).toBe('P0001');

    await db.as(admin, () => db.rpc('admin_resolve_report', { p_report_id: report!.id, p_status: 'resolved', p_note: 'Spoke to the driver; warning issued.' }));
    const [row] = await db.owner<{ status: string; resolved_by: string; resolution_note: string }>('select status, resolved_by, resolution_note from public.reports where id = $1', [report!.id]);
    expect(row).toMatchObject({ status: 'resolved', resolved_by: admin, resolution_note: 'Spoke to the driver; warning issued.' });
    expect(await db.owner(`select 1 from public.notifications where user_id = $1 and title = 'Your report was reviewed'`, [rider])).toHaveLength(1);
    // Reporters cannot touch the outcome themselves.
    expect((await db.rejects(() => db.as(rider, () => db.sql(`update public.reports set status = 'dismissed' where id = $1`, [report!.id])))).code).toBe(PERMISSION_DENIED);
  });

  it('keeps the audit log administrator-only and tamper-proof', async () => {
    await db.as(admin, () => db.rpc('admin_set_verification', { p_user_id: unverified, p_status: 'verified' }));
    expect(await db.as(admin, () => db.sql('select 1 from public.audit_log'))).toHaveLength(1);
    expect(await db.as(driver, () => db.sql('select 1 from public.audit_log'))).toHaveLength(0);
    expect((await db.rejects(() => db.as(admin, () => db.sql('delete from public.audit_log')))).code).toBe(PERMISSION_DENIED);
  });

  it('hands the dashboard compact, anonymous facts', async () => {
    await db.createRide(driver);
    const facts = await db.as(admin, () => db.rpc<{ profiles: unknown[]; rides: Array<Record<string, unknown>>; openReports: number }>('admin_analytics_facts'));
    expect(facts.profiles).toHaveLength(5);
    expect(facts.rides).toHaveLength(1);
    expect(JSON.stringify(facts)).not.toMatch(/@/);
    expect(Object.keys(facts.rides[0]!)).not.toContain('driverId');
    expect(facts.openReports).toBe(0);
  });
});

describe('manual verification & demo shortcut', () => {
  it('lets a non-campus member request a manual review', async () => {
    await db.as(unverified, () => db.rpc('submit_manual_review', { p_student_id_ref: '21071A0501', p_note: 'Third year CSE' }));
    const [row] = await db.owner<{ review_requested: boolean; student_id_ref: string; status: string }>(
      'select review_requested, student_id_ref, status from public.campus_verifications where user_id = $1',
      [unverified],
    );
    expect(row).toMatchObject({ review_requested: true, student_id_ref: '21071A0501', status: 'pending' });
  });

  it('validates the ID reference and refuses verified members', async () => {
    expect((await db.rejects(() => db.as(unverified, () => db.rpc('submit_manual_review', { p_student_id_ref: 'x!' })))).code).toBe('P0001');
    expect((await db.rejects(() => db.as(rider, () => db.rpc('submit_manual_review', { p_student_id_ref: '21071A0501' })))).message).toMatch(/already verified/);
  });

  it('refuses the demo shortcut unless demo mode is switched on', async () => {
    const error = await db.rejects(() => db.as(unverified, () => db.rpc('demo_verify_me')));
    expect(error.code).toBe(PERMISSION_DENIED);
    const [before] = await db.owner<{ verification_status: string }>('select verification_status from public.profiles where id = $1', [unverified]);
    expect(before?.verification_status).toBe('pending');

    await db.setDemoMode(true);
    await db.as(unverified, () => db.rpc('demo_verify_me'));
    const [after] = await db.owner<{ verification_status: string }>('select verification_status from public.profiles where id = $1', [unverified]);
    expect(after?.verification_status).toBe('verified');
    const [v] = await db.owner<{ method: string }>('select method from public.campus_verifications where user_id = $1', [unverified]);
    expect(v?.method).toBe('demo');
  });

  it('does not let a member flip demo mode themselves', async () => {
    const error = await db.rejects(() => db.as(rider, () => db.sql('update public.app_settings set demo_mode = true')));
    expect(error.code).toBe(PERMISSION_DENIED);
    const quiet = await db.as(rider, () => db.sql('select demo_mode from public.app_settings'));
    expect(quiet[0]).toMatchObject({ demo_mode: false });
  });
});
