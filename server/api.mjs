import { loginQueue } from './login-queue.mjs';
import { placeSchema } from '../src/lib/validation.ts';
import { z } from 'zod';
import { cleanImage, securityEvent } from './security.mjs';
import { createHash, randomBytes } from 'node:crypto';
import { hash, matches } from './password.mjs';
import { services } from '../src/services/local/index.ts';
import { createAuthService } from '../src/services/local/auth.ts';
import { createContext, SessionStore } from '../src/services/local/context.ts';
import { MemoryStorage } from '../src/services/local/db.ts';
import { ApiError, errors } from '../src/lib/errors.ts';
import { createRateLimiter } from '../src/lib/rateLimit.ts';
import { openStore } from './store.mjs';

const envelope = z.strictObject({
  call: z.string().max(100).regex(/^[a-zA-Z]+[.][a-zA-Z]+$/),
  args: z.array(z.unknown()).max(10),
});
const id = z.string().min(1).max(128);
const reason = z.string().max(1000).optional();
const inputs = new Map([
  ['requests.create', z.tuple([z.strictObject({
    rideId: id, seats: z.number().int().min(1).max(4), pickup: placeSchema,
    pickupKind: z.enum(['stop', 'recommended', 'custom']),
    walkDistanceM: z.number().nonnegative(), detourMin: z.number().nonnegative(),
    message: z.string().max(240).optional(), matchScore: z.number().min(0).max(100).optional(),
  })])],
  ['requests.respond', z.tuple([id, z.enum(['accept', 'reject'])])],
  ['admin.setVerification', z.tuple([id, z.enum(['pending', 'verified', 'rejected']), reason])],
  ['admin.setAccountStatus', z.tuple([id, z.enum(['active', 'suspended']), reason])],
]);
const digest = (token) => createHash('sha256').update(token).digest('hex');
const publicCalls = new Set([
  'auth.getSession',
  'auth.signIn',
  'auth.signUp',
  'auth.signOut',
  'verification.track',
  'rides.popularRoutes',
]);
const disabled = new Set([
  'auth.onAuthStateChange',
  'verification.demoVerify',
  'verification.sendCode',
  'verification.confirmCode',
]);
const ttl = 7 * 24 * 3600;

export function createBackend(path, secret, httpsOrigin) {
  const db = openStore(path, secret),
    { sql } = db;
  const limiter = createRateLimiter();
  const enqueue = loginQueue();
  const revokeSession = sql.prepare('DELETE FROM sessions WHERE digest=?');
  const purgeExpired = sql.prepare('DELETE FROM sessions WHERE expires<=?');
  const insertSession = sql.prepare('INSERT INTO sessions VALUES(?,?,?)');
  let nextPurge = 0;
  const credentials = sql.prepare(`SELECT c.id, c.password_hash, c.salt FROM credentials c
    JOIN profiles p ON p.id=c.id WHERE p.email=?`);
  const dummySalt = randomBytes(16).toString('hex');
  const dummyHash = randomBytes(64).toString('hex');
  const links = new Map();
  function sessionKey(req) {
    const token = req.headers.cookie?.match(/(?:^|;\s*)sr_session=([a-f0-9]{64})(?:;|$)/)?.[1];
    return digest(token || '');
  }
  function readDocument(req, res) {
    const entry = links.get(req.url);
    if (!entry || entry.expires <= Date.now() || entry.key !== sessionKey(req)) throw errors.forbidden();
    const doc = sql
      .prepare(
        `SELECT image FROM documents WHERE user_id=? AND EXISTS (
      SELECT 1 FROM sessions s JOIN profiles p ON p.id=s.user_id
      WHERE s.digest=? AND s.expires>? AND p.role='admin' AND p.account_status='active'
    )`,
      )
      .get(entry.userId, entry.key, Date.now());
    if (!doc) throw errors.forbidden();
    const [prefix, bytes] = doc.image.split(',');
    res.setHeader('Content-Type', prefix.slice(5, -7));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.end(Buffer.from(bytes, 'base64'));
  }
  async function dispatch(req, res, call, args) {
    const key = sessionKey(req);
    const row = sql
      .prepare(
        'SELECT user_id, role FROM sessions JOIN profiles ON profiles.id=sessions.user_id WHERE digest=? AND expires>? AND account_status=?',
      )
      .get(key, Date.now(), 'active');
    const storage = new MemoryStorage();
    const session = new SessionStore(storage, storage, 'session');
    if (row) session.set(row.user_id);
    if (call === 'auth.requestPasswordReset')
      throw errors.validation('Contact the owner of this Mac to reset your password. Email delivery is disabled.');
    if (!row && !publicCalls.has(call)) throw errors.unauthenticated();
    if (call.startsWith('admin.') && row?.role !== 'admin') throw errors.forbidden();
    const requestDb = { ...db };
    const ctx = createContext({
      db: requestDb,
      session,
      realtime: { emit() {} },
      flagStorage: storage,
      flagKey: 'flags',
      latencyMs: 0,
    });
    ctx.limiter = limiter;
    ctx.setFlags({ bots: false });
    const api = services(ctx);
    api.auth = createAuthService(ctx, hash, matches, true);
    const [group, method, ...extra] = call.split('.');
    if (extra.length || disabled.has(call) || !Object.hasOwn(api, group) || !Object.hasOwn(api[group], method))
      throw errors.forbidden();
    if (call === 'profiles.uploadAvatar') return (await cleanImage(args[0], 220000)).data;
    if (call === 'profiles.updateMe' && args[0]?.avatarUrl?.startsWith?.('data:'))
      args[0].avatarUrl = (await cleanImage(args[0].avatarUrl, 220000)).data;
    const schema = inputs.get(call);
    if (schema) {
      const parsed = schema.safeParse(args);
      if (!parsed.success) throw errors.validation('Invalid request parameters.');
      args = parsed.data;
    }
    if (['requests.create', 'messages.send', 'live.publish', 'live.getLocation'].includes(call)) {
      const rideId = call === 'requests.create' ? args[0].rideId : args[0];
      const thread = call === 'messages.send' ? args[1] : null;
      if (typeof rideId !== 'string' || (call === 'messages.send' && typeof thread !== 'string'))
        throw errors.validation('Invalid ride or conversation.');
      const scope = { call, rideId, actor: row.user_id, thread };
      if (call === 'live.getLocation') requestDb.read = fn => db.read(fn, scope);
      else requestDb.write = fn => db.write(fn, scope);
    }
    if (call === 'verification.submitApplication' || call === 'verification.reuploadDocument') {
      const submit = call === 'verification.submitApplication';
      const { file, data } = await cleanImage(submit ? args[0]?.document : args[0]);
      if (submit) args[0].document = file;
      else args[0] = file;
      requestDb.write = (fn) =>
        db.write((d) => {
          const out = fn(d);
          sql.prepare('INSERT OR REPLACE INTO documents VALUES (?,?)').run(row.user_id, data);
          return out;
        });
    }
    const login = call === 'auth.signUp' || call === 'auth.signIn';
    let result, verified;
    if (login) {
      const signIn = call === 'auth.signIn';
      const email = signIn ? args[0] : args[0]?.email;
      if (typeof email !== 'string' || email.length > 254 ||
          (signIn && (args.length !== 2 || typeof args[1] !== 'string' || args[1].length > 72)))
        throw errors.validation('Invalid credentials.');
      const normalized = email.trim().toLowerCase();
      const account = digest(normalized);
      result = await enqueue(req.socket?.remoteAddress, signIn, () => res.destroyed, async () => {
        limiter.assert('account:' + account, { max: 6, windowMs: 60000 });
        if (!signIn) return api.auth.signUp(args[0]);
        const user = credentials.get(normalized);
        const ok = await matches(args[1], user?.salt ?? dummySalt, user?.password_hash ?? dummyHash);
        if (!ok || !user) throw new ApiError('unauthenticated', 'Incorrect email or password.');
        if (res.destroyed) throw errors.rateLimited(1000);
        verified = { email: normalized, user };
        session.set(user.id);
        return { userId: user.id };
      }, res.once ? res : undefined, account);
    } else if (call === 'auth.getSession') {
      return row ? { userId: row.user_id } : null;
    } else {
      result = await api[group][method](...args);
    }
    if (call === 'admin.getApplicationDocument' && result) {
      for (const [url, link] of links) if (link.expires <= Date.now()) links.delete(url);
      const path = '/document/' + randomBytes(32).toString('hex');
      links.set(path, { key, userId: args[0], expires: Date.parse(result.expiresAt) });
      return { url: '/api' + path, expiresAt: result.expiresAt };
    }
    if (login || call === 'auth.signOut') {
      const id = session.get();
      const next = id ? randomBytes(32).toString('hex') : '';
      // Recheck the credentials and account under the same lock as session rotation.
      sql.exec('BEGIN IMMEDIATE');
      try {
        if (verified) {
          const current = credentials.get(verified.email);
          if (current?.id !== id || current.password_hash !== verified.user.password_hash ||
              current.salt !== verified.user.salt) throw errors.unauthenticated();
        }
        if (id && !sql.prepare("SELECT 1 FROM profiles WHERE id=? AND account_status='active'").get(id))
          throw errors.forbidden('Account suspended.');
        const now = Date.now();
        revokeSession.run(key);
        // Every session lookup checks expiry. Sweep stale rows once per minute
        // instead of scanning the entire sessions table on every sign-in.
        if (now >= nextPurge) purgeExpired.run(now);
        if (id) insertSession.run(digest(next), id, now + ttl * 1000);
        sql.exec('COMMIT');
        if (now >= nextPurge) nextPurge = now + 60000;
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      }
      res.setHeader(
        'Set-Cookie',
        'sr_session=' + next + '; Path=/api; HttpOnly; SameSite=Strict; Max-Age=' + (id ? ttl : 0) + (httpsOrigin ? '; Secure' : ''),
      );
    }
    if (call === 'admin.setAccountStatus' && args[1] === 'suspended')
      sql.prepare('DELETE FROM sessions WHERE user_id=?').run(args[0]);
    return result;
  }
  async function handle(req, res) {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    try {
      const { origin, host } = req.headers;
      if (httpsOrigin ? (!req.socket?.encrypted || 'https://' + host !== httpsOrigin) : !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) throw errors.forbidden();
      if (req.method === 'GET') return readDocument(req, res);
      if (
        origin !== (httpsOrigin || 'http://' + host) ||
        req.method !== 'POST' ||
        req.headers['content-type'] !== 'application/json'
      )
        throw errors.forbidden();
      const chunks = [];
      let total = 0;
      for await (const chunk of req) {
        total += chunk.length;
        if (total > 3000000) throw errors.validation('Upload too large.');
        chunks.push(chunk);
      }
      let body;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString(), (key, value) => {
          if (['__proto__', 'prototype', 'constructor'].includes(key)) throw Error();
          return value;
        });
      } catch {
        throw errors.validation('Invalid JSON.');
      }
      const parsed = envelope.safeParse(body);
      if (!parsed.success) throw errors.validation('Invalid request.');
      const { call, args } = parsed.data;
      if ((call === 'auth.signIn' || call === 'auth.signUp') && total > 8192)
        throw errors.validation('Authentication request too large.');
      const value = await dispatch(req, res, call, args);
      res.end(JSON.stringify({ value }));
    } catch (e) {
      const known = e instanceof ApiError;
      const { code, message, fieldErrors, retryAfterMs } = known
        ? e
        : errors.validation('Request could not be processed.');
      res.statusCode =
        { unauthenticated: 401, forbidden: 403, conflict: 409, rate_limited: 429, not_found: 404 }[code] || 400;
      securityEvent(known ? code : 'internal_error', res.statusCode);
      if (retryAfterMs) res.setHeader('Retry-After', String(Math.ceil(retryAfterMs / 1000)));
      res.end(JSON.stringify({ error: { code, message, fieldErrors, retryAfterMs } }));
    }
  }
  return { handle, close: () => sql.close() };
}
