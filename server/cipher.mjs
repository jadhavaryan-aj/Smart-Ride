import { Database } from '@signalapp/sqlcipher';
import { closeSync, existsSync, openSync, statSync } from 'node:fs';
import { databaseKey } from './keychain.mjs';

export function openCipher(path, secret, create = false) {
  const memory = path === ':memory:';
  const key = secret ?? databaseKey();
  if (!/^[a-f0-9]{64}$/.test(key)) throw Error('Invalid database key format');
  if (!memory) {
    if (create) closeSync(openSync(path, 'wx', 0o600));
    else if (!existsSync(path) || !statSync(path).size)
      throw Error('Missing or empty database. Restore a backup first.');
  }
  const db = new Database(path);
  try {
    db.exec("PRAGMA key = '" + key + "'");
    if (!db.pragma('cipher_version', { simple: true })) throw Error('SQLCipher unavailable');
    db.exec('PRAGMA busy_timeout=5000; PRAGMA temp_store=MEMORY; PRAGMA foreign_keys=ON;');
    db.prepare('SELECT count(*) FROM sqlite_schema').get();
  } catch {
    db.close();
    throw Error('Unable to open encrypted Smart Ride database. Check the key and database format.');
  }
  // Preserve the positional statement API used by the store and admin tools.
  return {
    close: () => db.close(),
    exec: (sql) => db.exec(sql),
    prepare(sql, options) {
      const stmt = db.prepare(sql, options);
      return {
        all: (...args) => stmt.all(args),
        get: (...args) => stmt.get(args),
        run: (...args) => stmt.run(args),
      };
    },
  };
}
