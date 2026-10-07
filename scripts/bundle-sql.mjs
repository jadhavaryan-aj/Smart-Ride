#!/usr/bin/env node
/**
 * Bundles the Supabase migrations and seed into one file you can paste into the SQL Editor:
 *   supabase/setup.sql
 *
 *   node scripts/bundle-sql.mjs           write supabase/setup.sql
 *   node scripts/bundle-sql.mjs --check   fail (exit 1) if setup.sql is out of date
 *
 * The migrations stay the source of truth (the Supabase CLI and the tests use them directly);
 * setup.sql is generated and has a guard at the top so running it twice fails loudly instead of
 * half-applying.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const supabaseDir = join(root, 'supabase');
export const BUNDLE_PATH = join(supabaseDir, 'setup.sql');

const read = (path) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n').replace(/\s+$/, '\n');

export function buildBundle() {
  const migrationDir = join(supabaseDir, 'migrations');
  const migrations = readdirSync(migrationDir)
    .filter((file) => file.endsWith('.sql'))
    .sort();
  const seedPath = join(supabaseDir, 'seed.sql');

  const parts = [
    `-- =============================================================================
-- SmartRide — complete database setup (GENERATED — do not edit; run \`npm run db:bundle\`)
--
-- Paste this whole file into Supabase → SQL Editor → New query → Run.
-- It contains, in order: ${migrations.join(', ')}${existsSync(seedPath) ? ', seed.sql' : ''}.
-- Run it ONCE on a fresh project. To start over, use a new project (or drop the public tables first).
-- =============================================================================

do $guard$
begin
  if to_regclass('public.profiles') is not null then
    raise exception 'SmartRide is already installed in this project (public.profiles exists). Nothing was changed. Use a fresh project to run the full setup again.';
  end if;
end
$guard$;
`,
  ];
  for (const file of migrations) {
    parts.push(`\n-- #############################################################################\n-- ${file}\n-- #############################################################################\n\n${read(join(migrationDir, file))}`);
  }
  if (existsSync(seedPath)) {
    parts.push(`\n-- #############################################################################\n-- seed.sql\n-- #############################################################################\n\n${read(seedPath)}`);
  }
  return parts.join('');
}

function main() {
  const next = buildBundle();
  if (process.argv.includes('--check')) {
    const current = existsSync(BUNDLE_PATH) ? readFileSync(BUNDLE_PATH, 'utf8').replace(/\r\n/g, '\n') : '';
    if (current !== next) {
      console.error('supabase/setup.sql is out of date. Run: npm run db:bundle');
      process.exit(1);
    }
    console.log('supabase/setup.sql is up to date.');
    return;
  }
  writeFileSync(BUNDLE_PATH, next, 'utf8');
  console.log(`Wrote supabase/setup.sql (${next.split('\n').length} lines).`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
