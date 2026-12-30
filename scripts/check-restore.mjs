import { randomBytes } from 'node:crypto';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

process.umask(0o077);
const kit = join(homedir(), 'SmartRide Recovery Kit');
const root = join(homedir(), 'Library/Application Support/SmartRideBackups');
const status = { time: new Date().toISOString(), verified: false };
const temp = mkdtempSync(join(tmpdir(), 'sr-restore-'));
try {
  const { decode } = await import(pathToFileURL(join(kit, 'restore.mjs')));
  const { restoreEncrypted } = await import(pathToFileURL(join(kit, 'runtime/snapshot.mjs')));
  const latest = JSON.parse(readFileSync(join(root, 'status.json'), 'utf8'));
  if (!latest.verified || !/^sr-[0-9TZ-]+\.srb$/.test(latest.snapshot)) throw Error('No verified snapshot');
  const { bytes, count } = decode(readFileSync(join(root, 'snapshots', latest.snapshot)));
  const tables = restoreEncrypted(bytes, join(temp, 'check.sqlite'), randomBytes(32).toString('hex'));
  if (tables !== count || tables !== latest.tables) throw Error('Table count mismatch');
  Object.assign(status, { verified: true, tables, snapshot: latest.snapshot });
} catch {
  process.exitCode = 1;
} finally {
  rmSync(temp, { recursive: true, force: true });
  writeFileSync(join(root, 'restore-check.json'), JSON.stringify(status));
  console.log(JSON.stringify(status));
}
