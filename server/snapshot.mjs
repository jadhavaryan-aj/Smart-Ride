import { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';
import { openCipher } from './cipher.mjs';
import { databaseKey } from './keychain.mjs';

const quote = (s) => '"' + s.replaceAll('"', '""') + '"';
function rows(db, sql) {
  const stmt = db.prepare(sql, { bigint: true });
  stmt.setReadBigInts?.(true);
  return stmt.all().map((row) => ({ ...row }));
}
function verify(db) {
  if (
    db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
    db.prepare('PRAGMA foreign_key_check').get()
  )
    throw Error('Database integrity check failed');
}
const catalog =
  "SELECT type,name,sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type,name";
// Rebuild a portable SQLite snapshot without putting plaintext on disk.
// Smart Ride uses rowid tables and generated columns. Only insert writable columns.
function copy(source, target) {
  source.exec('BEGIN');
  try {
    verify(source);
    const schema = rows(source, catalog);
    const tables = schema.filter((r) => r.type === 'table');
    if (
      !['profiles', 'credentials', 'documents', 'sessions', 'rides'].every((n) => tables.some((t) => t.name === n))
    )
      throw Error('Unexpected database schema');
    target.exec('PRAGMA foreign_keys=OFF; BEGIN IMMEDIATE');
    for (const { sql, name } of tables) {
      target.exec(sql);
      const table = quote(name);
      const cols = source
        .prepare('PRAGMA table_info(' + table + ')')
        .all()
        .map((c) => quote(c.name));
      const fields = ['rowid', ...cols];
      const insert = target.prepare(
        'INSERT INTO ' + table + ' (' + fields.join(',') + ') VALUES (' + fields.map(() => '?').join(',') + ')',
        { bigint: true },
      );
      for (const row of rows(
        source,
        'SELECT rowid AS __sr_row,' + cols.join(',') + ' FROM ' + table + ' ORDER BY rowid',
      ))
        insert.run(...Object.values(row));
    }
    for (const entry of schema) if (entry.type !== 'table') target.exec(entry.sql);
    for (const key of ['user_version', 'application_id'])
      target.exec('PRAGMA ' + key + '=' + source.prepare('PRAGMA ' + key).get()[key]);
    target.exec('COMMIT; PRAGMA foreign_keys=ON');
    verify(target);
    if (!isDeepStrictEqual(schema, rows(target, catalog))) throw Error('Schema mismatch');
    for (const { name } of tables) {
      const query = 'SELECT rowid AS __sr_row,* FROM ' + quote(name) + ' ORDER BY rowid';
      if (!isDeepStrictEqual(rows(source, query), rows(target, query))) throw Error('Row mismatch in ' + name);
    }
    return tables.length;
  } finally {
    source.exec('ROLLBACK');
  }
}
export function snapshot(path, secret) {
  const source = openCipher(path, secret);
  const mem = new DatabaseSync(':memory:');
  try {
    source.exec('PRAGMA query_only=ON');
    if (source.prepare('PRAGMA cipher_integrity_check').all().length) throw Error('Encrypted page check failed');
    copy(source, mem);
    return mem.serialize();
  } finally {
    mem.close();
    source.close();
  }
}
export function restoreEncrypted(bytes, path, secret = databaseKey(true)) {
  const mem = new DatabaseSync(':memory:');
  let db;
  try {
    mem.deserialize(bytes);
    mem.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON');
    db = openCipher(path, secret, true);
    const count = copy(mem, db);
    db.close();
    db = undefined;
    const roundTrip = snapshot(path, secret);
    const check = new DatabaseSync(':memory:');
    try {
      check.deserialize(roundTrip);
      for (const { name } of rows(mem, catalog).filter((t) => t.type === 'table')) {
        const q = 'SELECT rowid AS __sr_row,* FROM ' + quote(name) + ' ORDER BY rowid';
        if (!isDeepStrictEqual(rows(mem, q), rows(check, q))) throw Error('Reopen verification failed');
      }
    } finally {
      check.close();
    }
    return count;
  } finally {
    db?.close();
    mem.close();
  }
}
