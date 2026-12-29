import { promisify } from 'node:util';
import { scrypt, timingSafeEqual } from 'node:crypto';
const derive = promisify(scrypt);
export const hash = async (password, salt) =>
  (await derive(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 })).toString('hex');
export const matches = async (password, salt, digest) =>
  timingSafeEqual(Buffer.from(await hash(password, salt), 'hex'), Buffer.from(digest, 'hex'));
