import sharp from 'sharp';
import { errors } from '../src/lib/errors.ts';

let processing = 0;
export async function cleanImage(value, limit = 2 * 1024 * 1024) {
  const match = typeof value === 'string' && /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) throw errors.validation('Please select a JPEG, PNG or WebP image.');
  const bytes = Buffer.from(match[2], 'base64');
  if (bytes.length > limit) throw errors.validation('Image is too large.');
  if (processing >= 2) throw errors.rateLimited(1000);
  processing++;
  try {
    const input = sharp(bytes, { limitInputPixels: 25000000, failOn: 'warning' });
    const meta = await input.metadata();
    if (meta.format !== match[1] || meta.pages > 1) throw Error();
    const output = await input.autoOrient().toFormat(meta.format).toBuffer();
    if (output.length > limit) throw Error();
    const type = 'image/' + meta.format;
    return { file: new Blob([output], { type }), data: 'data:' + type + ';base64,' + output.toString('base64') };
  } catch {
    throw errors.validation('Choose a smaller, valid single-frame JPEG, PNG or WebP.');
  } finally {
    processing--;
  }
}

let windowStart = Date.now();
let denials = 0;
export function securityEvent(event, status) {
  if (Date.now() - windowStart >= 60000) {
    windowStart = Date.now();
    denials = 0;
  }
  if (event === 'internal_error' || ([401,403,429].includes(status) && ++denials === 10))
    console.error(JSON.stringify({ time: new Date().toISOString(), level: 'alert', event, status }));
  console.warn(JSON.stringify({ time: new Date().toISOString(), event, status }));
}

export function secureHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'", "base-uri 'none'", "object-src 'none'", "frame-ancestors 'none'",
    "form-action 'self'", "script-src 'self' 'wasm-unsafe-eval' https://api.mapbox.com https://cdn.jsdelivr.net/npm/tesseract.js@v7.0.0/ https://cdn.jsdelivr.net/npm/tesseract.js-core@v7.0.0/",
    "style-src 'self' 'unsafe-inline' https://api.mapbox.com", "img-src 'self' data: blob: https:",
    "worker-src 'self' blob:", "connect-src 'self' blob: data: https://*.mapbox.com https://*.mapbox.cn https://cdn.jsdelivr.net https://tessdata.projectnaptha.com",
  ].join('; '));
}
