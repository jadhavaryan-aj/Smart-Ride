import { randomBytes } from 'node:crypto';
import { openStore } from '../server/store.mjs';
import { hash } from '../server/password.mjs';
process.umask(0o077);
const email = process.argv[2]?.trim();
if (!email || !process.stdout.isTTY)
  throw Error('Run npm run reset-password -- account@example.com in a private terminal.');
const { sql } = openStore();
const password = randomBytes(20).toString('base64url') + 'A1';
const salt = randomBytes(16).toString('hex');
const digest = await hash(password, salt);
sql.exec('BEGIN IMMEDIATE');
const user = sql.prepare('SELECT id FROM profiles WHERE email=?').get(email);
if (!user) throw Error('No matching local account.');
sql.prepare('UPDATE credentials SET salt=?,password_hash=? WHERE id=?').run(salt, digest, user.id);
sql.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id);
sql.exec('COMMIT');
sql.close();
console.log('Sessions revoked. Save this new password privately:', password);
