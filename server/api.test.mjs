import { randomBytes } from 'node:crypto';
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
  const secret = randomBytes(32).toString('hex');
  let backend = createBackend(file, secret);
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
  const { sql } = openStore(file, secret);
  assert.equal(sql.prepare('SELECT count(*) n FROM credentials WHERE length(password_hash)=128').get().n, 2);
  sql.exec("UPDATE profiles SET role='admin',verification_status='verified' WHERE email='driver@example.org'");
  sql.close();
  backend = createBackend(file, secret);
  assert.deepEqual(await driver('auth.getSession'), session);
  assert.equal((await driver('profiles.getMe')).fullName, input.fullName);
  const { url } = await driver('admin.getApplicationDocument', rider.session.userId);
  await assert.rejects(passenger(url), { code: 'forbidden' });
  const { default: sharp } = await import('sharp');
  const decoded = await sharp(Buffer.from(await driver(url), 'base64')).raw().toBuffer();
  assert.deepEqual(decoded, await sharp(Buffer.from(document.split(',')[1], 'base64')).raw().toBuffer());
  await assert.rejects(passenger('profiles.uploadAvatar', 'data:image/png;base64,AAAA'), { code: 'validation' });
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
  const results = await Promise.allSettled([1, 2].map(() => driver('requests.respond', request.id, 'accept')));
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal((await passenger('rides.getDetail', ride.id)).ride.seatsAvailable, 1);
  await passenger('messages.send', ride.id, rider.session.userId, 'See you there');
  assert.equal((await driver('messages.listThreads'))[0].lastMessage.body, 'See you there');
  await passenger('messages.send', ride.id, rider.session.userId, 'Updated pickup');
  await driver('messages.send', ride.id, rider.session.userId, 'On my way');
  const thread = await passenger('messages.getThread', ride.id, rider.session.userId);
  assert.equal(thread.messages.length, 3);
  assert.equal(thread.messages.at(-1).body, 'On my way');

  const position = { lat: origin.lat, lng: origin.lng, heading: 90, progressM: 0,
    remainingM: 8000, etaMin: 25, source: 'gps' };
  await assert.rejects(passenger('live.publish', ride.id, position), { code: 'forbidden' });
  await driver('live.publish', ride.id, position);
  await driver('live.publish', ride.id, { ...position, progressM: 10 });
  assert.equal((await passenger('live.getLocation', ride.id)).progressM, 10);
  const observer = client();
  await observer('auth.signUp', { ...input, email: 'observer@example.org' });
  await assert.rejects(observer('live.getLocation', ride.id), { code: 'forbidden' });
  await assert.rejects(observer('messages.send', ride.id, rider.session.userId, 'Hello'), { code: 'forbidden' });
  const inspection = openStore(file, secret).sql;
  try {
    const count = inspection.prepare('SELECT count(*) n FROM notifications WHERE type=? AND user_id=?');
    assert.equal(count.get('new_message', session.userId).n, 1);
    assert.equal(count.get('driver_approaching', rider.session.userId).n, 1);
    assert.equal(inspection.prepare('PRAGMA foreign_key_check').all().length, 0);
  } finally {
    inspection.close();
  }
  await driver('auth.signOut');
  assert.equal(await driver('auth.getSession'), null);
  await assert.rejects(driver('auth.signIn', input.email, 'invalid'), { code: 'unauthenticated' });
  assert.deepEqual(await driver('auth.signIn', input.email, input.password), session);
});

test('SQLCipher rejects missing and incorrect keys and restores all tables with an independent key', async (t) => {
  const { snapshot, restoreEncrypted } = await import('./snapshot.mjs');
  const { DatabaseSync } = await import('node:sqlite');
  const dir = mkdtempSync(join(tmpdir(), 'smart-ride-encryption-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const source = join(dir, 'test.sqlite'),
    output = join(dir, 'restored.sqlite');
  const key = randomBytes(32).toString('hex'),
    other = randomBytes(32).toString('hex');
  const { sql } = openStore(source, key);
  sql.exec("INSERT INTO profiles(id,full_name,email) VALUES('sample','Test Account','test@example.invalid')");
  sql.close();
  const plain = new DatabaseSync(source, { readOnly: true });
  try {
    assert.throws(() => plain.prepare('SELECT * FROM profiles').all());
  } finally {
    plain.close();
  }
  assert.throws(() => openStore(source, other));
  const bytes = snapshot(source, key);
  assert.equal(restoreEncrypted(bytes, output, other), 22);
  assert.throws(() => restoreEncrypted(bytes, output, other), { code: 'EEXIST' });
  assert.throws(() => openStore(output, key));
  const restored = openStore(output, other);
  try {
    assert.equal(restored.sql.prepare('SELECT full_name FROM profiles').get().full_name, 'Test Account');
  } finally {
    restored.sql.close();
  }
});

test('retention previews changes, preserves pending applications and only clears reviewed images', async () => {
  const { reviewedImages } = await import('./retention.mjs');
  const { sql } = openStore(':memory:', randomBytes(32).toString('hex'));
  try {
    for (const status of ['pending', 'verified', 'rejected']) {
      sql.prepare('INSERT INTO profiles(id,full_name,email) VALUES(?,?,?)').run(status, 'Test Account', status+'@example.invalid');
      sql.prepare("INSERT INTO campus_verifications(user_id,method,status,document_path,document_uploaded_at,reviewed_at) VALUES(?,'manual_review',?,?,'2020-01-01','2020-01-02')").run(status,status,status);
      sql.prepare("INSERT INTO documents VALUES(?, 'sample')").run(status);
    }
    assert.equal(reviewedImages(sql, 90), 2);
    assert.equal(reviewedImages(sql, 90, true), 2);
    assert.equal(reviewedImages(sql, 90), 0);
    assert.equal(sql.prepare('SELECT user_id FROM documents').get().user_id, 'pending');
  } finally { sql.close(); }
});

test('HTTPS origin, session cookie, throttling and role boundaries', async (t) => {
  const origin = 'https://campus.example';
  const backend = createBackend(':memory:', randomBytes(32).toString('hex'), origin);
  t.after(backend.close);
  let cookie = '';
  async function rpc(call, args, client = 'local') {
    const req = Readable.from([Buffer.from(JSON.stringify({ call, args }))]);
    req.socket = { encrypted: true, remoteAddress: client };
    req.method = 'POST';
    req.headers = { host: 'campus.example', origin, cookie, 'content-type': 'application/json' };
    let result;
    await backend.handle(req, {
      setHeader(k,v) {
        if (k === 'Set-Cookie') {
          assert.match(v, /; Secure/);
          cookie = v.split(';')[0];
        }
      },
      end(data) { result = JSON.parse(data); },
    });
    return result.error?.code || 'ok';
  }
  for (const role of ['student','staff','faculty']) {
    assert.equal(await rpc('auth.signUp', [{ role, email: role+'@example.org', fullName:'Test Person', password:'TestOnly1234', phone:'9876543210' }]), 'ok');
    assert.equal(await rpc('admin.getAnalytics', []), 'forbidden');
  }
  for (let i=0;i<6;i++) assert.equal(await rpc('auth.signIn', ['unknown@example.org','test']), 'unauthenticated');
  assert.equal(await rpc('auth.signIn', ['UNKNOWN@example.org','test'],'other'), 'rate_limited');
  for (let i=0;i<6;i++) assert.equal(await rpc('auth.signIn', [i+'@example.org','test']), 'unauthenticated');
  assert.equal(await rpc('auth.signIn', ['another@example.org','test']), 'rate_limited');
});

test('login queue bounds concurrent work and releases successful reservations', async () => {
  const { loginQueue } = await import('./login-queue.mjs');
  const enqueue = loginQueue(4, 200);
  let peak = 0, running = 0;
  const jobs = Array.from({ length: 200 }, (_, id) => enqueue('campus', true, () => false, async () => {
    peak = Math.max(peak, ++running);
    await new Promise(resolve => setImmediate(resolve));
    running--;
    return id;
  }));
  assert.throws(() => enqueue('campus', true, () => false, async () => {}), { code: 'rate_limited' });
  assert.equal(new Set(await Promise.all(jobs)).size, 200);
  assert.equal(peak, 4);
});

test('concurrent failures cannot overspend client or global budgets', async () => {
  const { loginQueue } = await import('./login-queue.mjs');
  const enqueue = loginQueue();
  const fail = client => enqueue(client, true, () => false, async () => {
    await new Promise(resolve => setImmediate(resolve));
    throw Error('failed');
  });
  const results = await Promise.allSettled(Array.from({ length: 40 }, (_, i) => fail(i < 20 ? 'a' : 'b')));
  const failures = items => items.filter(r => r.reason.message === 'failed').length;
  assert.equal(failures(results.slice(0,20)), 15);
  assert.equal(failures(results), 25);
  assert.equal(results.filter(r => r.reason.code === 'rate_limited').length, 15);
});

test('default queue accepts a 500-user burst without increasing scrypt concurrency', async () => {
  const { loginQueue } = await import('./login-queue.mjs');
  const enqueue = loginQueue();
  let active = 0, peak = 0;
  const jobs = Array.from({ length: 500 }, (_, id) => enqueue('campus', true, () => false, async () => {
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setImmediate(resolve));
    active--;
    return id;
  }));
  assert.equal(new Set(await Promise.all(jobs)).size, 500);
  assert.equal(peak, 8);
});

test('a disconnected waiter frees capacity before an active login finishes', async () => {
  const { EventEmitter } = await import('node:events');
  const { loginQueue } = await import('./login-queue.mjs');
  const enqueue = loginQueue(1, 2);
  const response = new EventEmitter();
  const gate = Promise.withResolvers();
  const first = enqueue('campus', true, () => false, () => gate.promise);
  const queued = enqueue('campus', true, () => false, () => assert.fail('cancelled login ran'), response);
  response.emit('close');
  await assert.rejects(queued, { code: 'rate_limited' });
  const next = enqueue('campus', true, () => false, async () => 'ok', response);
  gate.resolve();
  await first;
  assert.equal(await next, 'ok');
  assert.equal(response.listenerCount('close'), 0);
});

test('1,000 distinct accounts can queue while duplicate attempts and overflow are bounded', async () => {
  const { loginQueue } = await import('./login-queue.mjs');
  const enqueue = loginQueue();
  const gate = Promise.withResolvers();
  let active = 0, peak = 0;
  const submit = account => enqueue('campus', true, () => false, async () => {
    peak = Math.max(peak, ++active);
    await gate.promise;
    active--;
    return account;
  }, undefined, account);
  const jobs = Array.from({ length: 1000 }, (_, i) => submit('member-' + i));
  for (let i = 0; i < 5; i++) jobs.push(submit('member-0'));
  assert.throws(() => submit('member-0'), { code: 'rate_limited' });
  for (let i = 0; i < 19; i++) jobs.push(submit('extra-' + i));
  assert.throws(() => submit('overflow'), { code: 'rate_limited' });
  gate.resolve();
  const results = await Promise.all(jobs);
  assert.equal(new Set(results.slice(0, 1000)).size, 1000);
  assert.equal(peak, 8);
  assert.equal(await submit('member-0'), 'member-0');
});
