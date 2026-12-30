import { databaseKey } from '../server/keychain.mjs';
import { openStore } from '../server/store.mjs';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
process.umask(0o077);
const path = process.env.SMARTRIDE_DB || join(homedir(), 'Library/Application Support/SmartRide/smartride.sqlite');
if (existsSync(path)) throw Error('Refusing to initialize an existing database.');
openStore(path, databaseKey(true)).sql.close();
