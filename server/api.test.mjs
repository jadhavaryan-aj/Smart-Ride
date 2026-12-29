import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createBackend } from './api.mjs';
import { openStore } from './store.mjs';

test('private accounts, persistent sessions, ride approval and logout', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'smart-ride-'));
  const file = join(dir, 'test.sqlite');
  let backend = createBackend(file);
  t.after(() => {
    backend.close();
    rmSync(dir, { recursive: true, force: true });
  });
  function client() {
    let cookie = '';
    return async (call, ...args) => {
      const req = Readable.from([Buffer.from(JSON.stringify({ call, args }))]);
      req.headers = { host: 'localhost', origin: 'http://localhost', cookie, 'content-type': 'application/json' };
      const download = call.startsWith('/api/document/');
      req.method = download ? 'GET' : 'POST';
      req.url = call.slice(4);
      let body;
      await backend.handle(req, {
        setHeader(k, v) {
          if (k === 'Set-Cookie') {
            assert.match(v, /HttpOnly/);
            cookie = v.split(';')[0];
          }
        },
        end(data) {
          body = Buffer.isBuffer(data) ? { value: data.toString('base64') } : JSON.parse(data);
        },
      });
      if (body.error) throw Object.assign(new Error(body.error.message), body.error);
      return body.value;
    };
  }
  const driver = client(),
    passenger = client();
  const input = {
    fullName: 'Test Driver',
    email: 'driver@example.org',
    password: 'TestOnly1234',
    phone: '9876543210',
    role: 'student',
  };
  await assert.rejects(driver('profiles.getMe'), { code: 'unauthenticated' });
  await assert.rejects(driver('auth.signUp', { ...input, role: 'admin' }), { code: 'validation' });
  const { session } = await driver('auth.signUp', input);
  await assert.rejects(driver('verification.demoVerify'), { code: 'forbidden' });
  await assert.rejects(driver('admin.getAnalytics'), { code: 'forbidden' });
  const rider = await passenger('auth.signUp', { ...input, email: 'rider@example.org', fullName: 'Test Rider' });
  const document =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  await passenger('verification.submitApplication', {
    studentIdRef: '22071A0503',
    fullName: 'Test Rider',
    document,
  });
  await assert.rejects(driver('admin.getApplicationDocument', rider.session.userId), { code: 'forbidden' });
  backend.close();
  const { sql } = openStore(file);
  assert.equal(sql.prepare('SELECT count(*) n FROM credentials WHERE length(password_hash)=128').get().n, 2);
  sql.exec("UPDATE profiles SET role='admin',verification_status='verified' WHERE email='driver@example.org'");
  sql.close();
  backend = createBackend(file);
  assert.deepEqual(await driver('auth.getSession'), session);
  assert.equal((await driver('profiles.getMe')).fullName, input.fullName);
  const { url } = await driver('admin.getApplicationDocument', rider.session.userId);
  await assert.rejects(passenger(url), { code: 'forbidden' });
  assert.equal(await driver(url), document.split(',')[1]);
  await driver('admin.reviewApplication', rider.session.userId, { decision: 'approve' });
  const origin = { name: 'Miyapur', lat: 17.4948, lng: 78.3573 };
  const [ride] = await driver('rides.create', {
    origin,
    destination: { name: 'Campus', lat: 17.5397, lng: 78.3866 },
    stops: [],
    date: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    time: '10:15',
    recurrence: { kind: 'none', days: [], weeks: 1 },
    vehicleType: 'car',
    vehicleLabel: 'Test car',
    seatsTotal: 2,
    autoAccept: false,
    preferences: { smoking: 'not_allowed', music: 'soft', genderPolicy: 'anyone' },
    notes: '',
    distanceKm: 8,
    durationMin: 25,
  });
  const { request } = await passenger('requests.create', {
    rideId: ride.id,
    seats: 1,
    pickup: origin,
    pickupKind: 'stop',
    walkDistanceM: 0,
    detourMin: 0,
  });
  await assert.rejects(passenger('requests.respond', request.id, 'accept'), { code: 'forbidden' });
  await driver('requests.respond', request.id, 'accept');
  assert.equal((await passenger('rides.getDetail', ride.id)).ride.seatsAvailable, 1);
  await passenger('messages.send', ride.id, rider.session.userId, 'See you there');
  assert.equal((await driver('messages.listThreads'))[0].lastMessage.body, 'See you there');
  await driver('auth.signOut');
  assert.equal(await driver('auth.getSession'), null);
  await assert.rejects(driver('auth.signIn', input.email, 'invalid'), { code: 'unauthenticated' });
  assert.deepEqual(await driver('auth.signIn', input.email, input.password), session);
});
