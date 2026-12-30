import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

const service = 'com.smartride.sqlcipher.v1';
const account = 'database';
function security(args, input) {
  return spawnSync('/usr/bin/security', args, { input, encoding: 'utf8', timeout: 20000 });
}

// Only initial setup or recovery may create a key. Never replace an existing key.
export function databaseKey(create = false) {
  const lookup = () => security(['find-generic-password', '-s', service, '-a', account, '-w']);
  let result = lookup();
  if (create && result.status === 44) {
    const secret = randomBytes(32).toString('hex');
    // Interactive mode keeps the key out of the process arguments and shell history.
    security(['-i'], 'add-generic-password -a ' + account + ' -s ' + service + ' -w ' + secret + '\n');
    result = lookup();
    if (result.stdout?.trim() !== secret) throw Error('Unable to provision Smart Ride Keychain entry');
  }
  const value = result.stdout?.trim();
  if (result.status !== 0 || !/^[a-f0-9]{64}$/.test(value))
    throw Error('Smart Ride database key unavailable. Check your login Keychain or recover from a backup.');
  return value;
}
