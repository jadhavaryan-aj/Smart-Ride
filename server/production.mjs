import { createServer } from 'node:https';
import { readFileSync } from 'node:fs';
import sirv from 'sirv';
import { createBackend } from './api.mjs';
import { secureHeaders, securityEvent } from './security.mjs';

process.umask(0o077);
const origin = new URL(process.env.SMART_RIDE_ORIGIN);
if (origin.protocol !== 'https:' || origin.origin !== process.env.SMART_RIDE_ORIGIN)
  throw Error('Set SMART_RIDE_ORIGIN to an HTTPS origin without a trailing slash.');
const tls = {
  key: readFileSync(process.env.SMART_RIDE_KEY),
  cert: readFileSync(process.env.SMART_RIDE_CERT),
  minVersion: 'TLSv1.2',
};
const assets = sirv('dist', { single: true, etag: true });
const backend = createBackend(undefined, undefined, origin.origin);
const server = createServer(tls, (req, res) => {
  secureHeaders(res);
  if (req.headers.host !== origin.host) return res.writeHead(403).end();
  if (/^\/api(?:\/|$|\?)/.test(req.url)) {
    req.url = req.url.slice(4) || '/';
    return backend.handle(req, res);
  }
  if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end();
  assets(req, res);
});
server.once('close', backend.close);
server.on('tlsClientError', () => securityEvent('tls_error', 0));
server.listen(Number(origin.port || 443), process.env.SMART_RIDE_BIND || '127.0.0.1');
