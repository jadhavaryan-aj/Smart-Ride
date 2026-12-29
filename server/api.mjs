import { createHash, randomBytes } from 'node:crypto';
import { hash, matches } from './password.mjs';
import { services } from '../src/services/local/index.ts';
import { createAuthService } from '../src/services/local/auth.ts';
import { createContext, SessionStore } from '../src/services/local/context.ts';
import { MemoryStorage } from '../src/services/local/db.ts';
import { ApiError, errors } from '../src/lib/errors.ts';
import { createRateLimiter } from '../src/lib/rateLimit.ts';
import { openStore } from './store.mjs';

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

function image(value) {
  const match =
    typeof value === 'string' && /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(value);
  if (!match) throw errors.validation('Please select a JPEG, PNG or WebP image.');
  return new Blob([Buffer.from(match[2], 'base64')], { type: match[1] });
}

export function createBackend(path) {
  const db = openStore(path),
    { sql } = db;
  const limiter = createRateLimiter();
  let pending = 0;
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
        'SELECT user_id FROM sessions JOIN profiles ON profiles.id=sessions.user_id WHERE digest=? AND expires>? AND account_status=?',
      )
      .get(key, Date.now(), 'active');
    const storage = new MemoryStorage();
    const session = new SessionStore(storage, storage, 'session');
    if (row) session.set(row.user_id);
    if (call === 'auth.requestPasswordReset')
      throw errors.validation('Contact the owner of this Mac to reset your password. Email delivery is disabled.');
    if (!row && !publicCalls.has(call)) throw errors.unauthenticated();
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
    if (call === 'auth.signIn' || call === 'auth.signUp') {
      limiter.assert('auth-total', { max: 25, windowMs: 60000 });
      if (
        call === 'auth.signIn' &&
        (typeof args[0] !== 'string' || args[0].length > 254 || typeof args[1] !== 'string' || args[1].length > 72)
      )
        throw errors.validation('Invalid credentials.');
      if (pending >= 2) throw errors.rateLimited(1000);
    }
    if (call === 'profiles.uploadAvatar') {
      const file = image(args[0]);
      if (file.size > 220000) throw errors.validation('Choose an image under 200 KB.');
      return args[0];
    }
    if (call === 'verification.submitApplication' || call === 'verification.reuploadDocument') {
      const submit = call === 'verification.submitApplication';
      const data = submit ? args[0].document : args[0];
      if (submit) args[0].document = image(data);
      else args[0] = image(data);
      requestDb.write = (fn) =>
        db.write((d) => {
          const out = fn(d);
          sql.prepare('INSERT OR REPLACE INTO documents VALUES (?,?)').run(row.user_id, data);
          return out;
        });
    }
    const login = call === 'auth.signUp' || call === 'auth.signIn';
    if (login) pending++;
    let result;
    try {
      result = await api[group][method](...args);
    } finally {
      if (login) pending--;
    }
    if (call === 'admin.getApplicationDocument' && result) {
      for (const [url, link] of links) if (link.expires <= Date.now()) links.delete(url);
      const path = '/document/' + randomBytes(32).toString('hex');
      links.set(path, { key, userId: args[0], expires: Date.parse(result.expiresAt) });
      return { url: '/api' + path, expiresAt: result.expiresAt };
    }
    if (login || call === 'auth.signOut') {
      const id = session.get();
      if (id && !sql.prepare("SELECT 1 FROM profiles WHERE id=? AND account_status='active'").get(id))
        throw errors.forbidden('Account suspended.');
      const next = id ? randomBytes(32).toString('hex') : '';
      sql.prepare('DELETE FROM sessions WHERE digest=? OR expires<=?').run(key, Date.now());
      if (id) sql.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(next), id, Date.now() + ttl * 1000);
      res.setHeader(
        'Set-Cookie',
        'sr_session=' + next + '; Path=/api; HttpOnly; SameSite=Strict; Max-Age=' + (id ? ttl : 0),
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
      if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) throw errors.forbidden();
      if (req.method === 'GET') return readDocument(req, res);
      if (
        origin !== 'http://' + host ||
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
      const { call, args } = JSON.parse(Buffer.concat(chunks).toString());
      if (typeof call !== 'string' || !Array.isArray(args) || args.length > 10)
        throw errors.validation('Invalid request.');
      const value = await dispatch(req, res, call, args);
      res.end(JSON.stringify({ value }));
    } catch (e) {
      const known = e instanceof ApiError;
      if (!known) console.error('API error', e.code || e.name, e.stack?.split('\n')[1]);
      const { code, message, fieldErrors, retryAfterMs } = known
        ? e
        : errors.validation('Request could not be processed.');
      res.statusCode =
        { unauthenticated: 401, forbidden: 403, conflict: 409, rate_limited: 429, not_found: 404 }[code] || 400;
      res.end(JSON.stringify({ error: { code, message, fieldErrors, retryAfterMs } }));
    }
  }
  return { handle, close: () => sql.close() };
}
