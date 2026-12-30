import { openCipher } from '../server/cipher.mjs';
import { reviewedImages } from '../server/retention.mjs';
import { homedir } from 'node:os';
import { join } from 'node:path';
const sql = openCipher(process.env.SMARTRIDE_DB || join(homedir(), 'Library/Application Support/SmartRide/smartride.sqlite'));
try {
  const apply = process.argv[3] === '--apply';
  console.log(apply ? 'Removed:' : 'Eligible:', reviewedImages(sql, Number(process.argv[2]), apply));
} finally {
  sql.close();
}
