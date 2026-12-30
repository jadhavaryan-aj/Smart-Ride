import { openCipher } from './cipher.mjs';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';

const tables = {
  profiles: 'profiles',
  users: 'credentials',
  preferences: 'user_preferences',
  verifications: 'campus_verifications',
  rides: 'rides',
  stops: 'ride_stops',
  requests: 'ride_requests',
  passengers: 'ride_passengers',
  messages: 'ride_messages',
  notifications: 'notifications',
  ratings: 'ratings',
  reports: 'reports',
  emergencyContacts: 'emergency_contacts',
  savedPlaces: 'saved_places',
  live: 'ride_live_locations',
  audit: 'audit_log',
};
const json = new Set(['tags', 'read_by', 'recurrence', 'data']);
const camel = (name) => name.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
const place = (r, key) => ({ name: r[key + 'Name'], lat: r[key + 'Lat'], lng: r[key + 'Lng'] });
const flat = (key, p) => ({ [key + 'Name']: p.name, [key + 'Lat']: p.lat, [key + 'Lng']: p.lng });

export function openStore(
  path = process.env.SMARTRIDE_DB || join(homedir(), 'Library/Application Support/SmartRide/smartride.sqlite'),
  secret,
) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const fresh = path === ':memory:' || !existsSync(path);
  if (fresh && !secret)
    throw Error(
      'Missing Smart Ride database. Restore a backup or explicitly run npm run db:init for a new installation.',
    );
  const sql = openCipher(path, secret, fresh);
  sql.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  if (fresh) sql.exec(readFileSync(new URL('../database/schema.sql', import.meta.url), 'utf8'));
  sql.exec(`
    CREATE TABLE IF NOT EXISTS credentials (
      id TEXT PRIMARY KEY REFERENCES profiles ON DELETE CASCADE,
      password_hash TEXT NOT NULL, salt TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (
      digest TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES profiles ON DELETE CASCADE,
      expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS documents (
      user_id TEXT PRIMARY KEY REFERENCES profiles ON DELETE CASCADE, image TEXT NOT NULL);
  `);
  const specs = Object.entries(tables).map(([key, table]) => {
    const cols = sql.prepare('PRAGMA table_info(' + table + ')').all();
    const pk = cols.find((c) => c.pk).name;
    return {
      key,
      table,
      cols,
      pk,
      select: sql.prepare('SELECT * FROM ' + table),
      remove: sql.prepare('DELETE FROM ' + table + ' WHERE ' + pk + '=?'),
    };
  });
  // These operations only mutate one ride. Keep the existing service rules and
  // transaction, but never load unrelated rides, credentials or message history.
  const related = {
    profiles: sql.prepare('SELECT * FROM profiles WHERE id IN (?, ?, (SELECT driver_id FROM rides WHERE id=?))'),
    preferences: sql.prepare('SELECT * FROM user_preferences WHERE user_id IN (?, ?, (SELECT driver_id FROM rides WHERE id=?))'),
    rides: sql.prepare('SELECT * FROM rides WHERE id=?'),
    stops: sql.prepare('SELECT * FROM ride_stops WHERE ride_id=?'),
    passengers: sql.prepare('SELECT * FROM ride_passengers WHERE ride_id=?'),
    requests: sql.prepare('SELECT * FROM ride_requests WHERE ride_id=?'),
    live: sql.prepare('SELECT * FROM ride_live_locations WHERE ride_id=?'),
    messages: sql.prepare('SELECT * FROM ride_messages WHERE ride_id=? AND thread_user_id=? LIMIT 1'),
  };
  const unread = sql.prepare(`SELECT * FROM notifications WHERE user_id IN (?, (SELECT driver_id FROM rides WHERE id=?))
    AND type='new_message' AND read_at IS NULL AND json_extract(data,'$.rideId')=?
    AND json_extract(data,'$.threadUserId')=?`);
  const approach = sql.prepare(`SELECT * FROM notifications WHERE user_id IN
    (SELECT passenger_id FROM ride_passengers WHERE ride_id=? AND status='confirmed')
    AND json_extract(data,'$.rideId')=?`);

  function rideRows({ call, rideId, actor, thread }) {
    const data = {
      profiles: related.profiles.all(actor, thread, rideId),
      preferences: related.preferences.all(actor, thread, rideId),
      rides: related.rides.all(rideId),
      stops: related.stops.all(rideId),
      passengers: related.passengers.all(rideId),
    };
    if (call === 'requests.create' || call === 'messages.send')
      data.requests = related.requests.all(rideId);
    if (call === 'messages.send') {
      // Only existence is needed for the prior relationship check.
      data.messages = related.messages.all(rideId, thread);
      data.notifications = unread.all(thread, rideId, rideId, thread);
    } else if (call === 'live.publish' || call === 'live.getLocation') {
      data.live = related.live.all(rideId);
      if (call === 'live.publish') data.notifications = approach.all(rideId, rideId);
    }
    return data;
  }

  function load(scope) {
    const subset = scope && rideRows(scope);
    const d = { version: 8, seededAt: new Date().toISOString(), botTasks: [] };
    for (const { key, cols, select } of specs) {
      d[key] = (subset ? subset[key] ?? [] : select.all()).map((row) =>
        Object.fromEntries(
          cols.map(({ name, type }) => {
            const value = row[name];
            return [
              camel(name),
              json.has(name)
                ? JSON.parse(value)
                : type.toUpperCase() === 'BOOLEAN' || name === 'ocr_used'
                  ? Boolean(value)
                  : value,
            ];
          }),
        ),
      );
    }
    for (const p of d.profiles) {
      p.memberSince = p.createdAt;
      const { userId, createdAt, updatedAt, ...prefs } = d.preferences.find((x) => x.userId === p.id);
      p.preferences = prefs;
    }
    for (const u of d.users) u.email = d.profiles.find((p) => p.id === u.id).email;
    for (const v of d.verifications)
      Object.assign(v, { hasDocument: !!v.documentPath, code: null, codeExpiresAt: null });
    for (const r of d.rides) {
      r.departAt = r.departsAt;
      r.preferences = { smoking: r.smoking, music: r.music, genderPolicy: r.genderPolicy };
      r.stops = d.stops.filter((s) => s.rideId === r.id).sort((a, b) => a.position - b.position);
    }
    for (const r of [...d.requests, ...d.passengers])
      Object.assign(r, { pickup: place(r, 'pickup'), dropoff: place(r, 'dropoff') });
    for (const p of d.savedPlaces) p.place = { name: p.name, lat: p.lat, lng: p.lng };
    return d;
  }

  // Compare rows by primary key. Only changed records are written, in foreign-key order.
  function rows(d) {
    const shape = {
      ...d,
      profiles: d.profiles.map((p) => ({ ...p, createdAt: p.memberSince })),
      preferences: d.profiles.map((p) => ({ ...p.preferences, userId: p.id })),
      verifications: d.verifications.map((v) => ({ ...v, documentPath: v.hasDocument ? v.userId : null })),
      rides: d.rides.map((r) => ({
        ...r,
        ...r.preferences,
        departsAt: r.departAt,
        ...flat('origin', r.stops[0]),
        ...flat('destination', r.stops.at(-1)),
      })),
      stops: d.rides.flatMap((r) => r.stops.map((s) => ({ ...s, rideId: r.id }))),
      savedPlaces: d.savedPlaces.map((p) => ({ ...p, name: p.place.name, lat: p.place.lat, lng: p.place.lng })),
    };
    for (const k of ['requests', 'passengers'])
      shape[k] = d[k].map((r) => ({ ...r, ...flat('pickup', r.pickup), ...flat('dropoff', r.dropoff) }));
    return specs.map(
      ({ key, cols, pk }) =>
        new Map(
          shape[key].map((r) => {
            const row = {};
            for (const { name } of cols) {
              const v = r[camel(name)];
              if (v !== undefined)
                row[name] = json.has(name) ? JSON.stringify(v) : typeof v === 'boolean' ? Number(v) : v;
            }
            return [row[pk], row];
          }),
        ),
    );
  }
  function write(fn, scope) {
    sql.exec('BEGIN IMMEDIATE');
    try {
      const data = load(scope),
        before = rows(data);
      const result = fn(data),
        after = rows(data);
      for (let i = specs.length - 1; i >= 0; i--)
        for (const id of before[i].keys()) if (!after[i].has(id)) specs[i].remove.run(id);
      specs.forEach(({ table, pk }, i) => {
        for (const [id, row] of after[i]) {
          const prior = before[i].get(id);
          if (JSON.stringify(prior) === JSON.stringify(row)) continue;
          const names = Object.keys(row);
          if (prior)
            sql
              .prepare('UPDATE ' + table + ' SET ' + names.map((n) => n + '=?').join(',') + ' WHERE ' + pk + '=?')
              .run(...Object.values(row), id);
          else
            sql
              .prepare(
                'INSERT INTO ' +
                  table +
                  ' (' +
                  names.join(',') +
                  ') VALUES (' +
                  names.map(() => '?').join(',') +
                  ')',
              )
              .run(...Object.values(row));
        }
      });
      sql.exec('COMMIT');
      return result;
    } catch (e) {
      sql.exec('ROLLBACK');
      throw e;
    }
  }
  return {
    sql,
    write,
    read: (fn, scope) => fn(load(scope)),
    reset() {
      throw Error('Reset disabled');
    },
  };
}
