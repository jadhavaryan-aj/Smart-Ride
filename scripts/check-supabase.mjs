#!/usr/bin/env node
/**
 * "Doctor" for your Supabase project: checks that the database was set up and locked down the way
 * SmartRide expects, using ONLY the public anon key from .env.local — the same access the browser has.
 * It reads data and attempts a few things that must be refused; it never writes anything.
 *
 *   npm run supabase:check
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function loadEnv() {
  const env = {};
  for (const name of ['.env', '.env.local']) {
    const path = join(root, name);
    if (!existsSync(path)) continue;
    for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
      const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
      if (match && !line.trim().startsWith('#')) env[match[1]] = match[2].replace(/^["']|["']$/g, '');
    }
  }
  return { ...env, ...Object.fromEntries(Object.entries(process.env).filter(([key]) => key.startsWith('VITE_'))) };
}

const env = loadEnv();
const url = (env.VITE_SUPABASE_URL ?? '').replace(/\/+$/, '');
const key = env.VITE_SUPABASE_ANON_KEY ?? '';

const results = [];
const check = (ok, title, detail = '') => results.push({ ok, title, detail });
const finish = () => {
  console.log('');
  for (const { ok, title, detail } of results) {
    console.log(`${ok ? '  ✓' : '  ✗'} ${title}${detail ? `\n      ${detail}` : ''}`);
  }
  const failed = results.filter((r) => !r.ok).length;
  console.log(failed === 0 ? '\nAll checks passed — SmartRide can use this project.\n' : `\n${failed} check${failed === 1 ? '' : 's'} failed. Fix the ✗ items above and run this again.\n`);
  process.exit(failed === 0 ? 0 : 1);
};

if (!url || !key) {
  check(false, 'Supabase variables are set in .env.local', 'Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (Supabase → Project Settings → API).');
  finish();
}
if (!/^https?:\/\//.test(url)) {
  check(false, 'VITE_SUPABASE_URL looks like a URL', `Got "${url}". It should look like https://abcdefgh.supabase.co`);
  finish();
}
if (/service_role/i.test(Buffer.from(key.split('.')[1] ?? '', 'base64url').toString('utf8'))) {
  check(false, 'The key is the public anon key', 'This looks like the service_role key. NEVER put that in the app — use the "anon public" key instead.');
  finish();
}
check(true, 'Supabase variables are set', url);

const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const refused = (error) => Boolean(error) && (error.code === '42501' || error.status === 401 || error.status === 403 || /permission denied/i.test(error.message ?? ''));

try {
  // 1. Reachable, and the schema + seed are there.
  const domains = await client.from('allowed_email_domains').select('domain');
  if (domains.error && /fetch failed|failed to fetch|network|ENOTFOUND|ECONNREFUSED|timed? ?out/i.test(`${domains.error.message} ${domains.error.details ?? ''}`)) {
    check(false, 'Supabase is reachable', `Could not connect to ${url}. Check VITE_SUPABASE_URL (it should look like https://abcdefgh.supabase.co), that the project is not paused, and your internet connection.`);
    finish();
  }
  if (domains.error) {
    check(
      false,
      'Database is set up (campus email domains readable)',
      /does not exist|schema cache|PGRST205|42P01/i.test(`${domains.error.code} ${domains.error.message}`)
        ? 'The tables are missing. Run supabase/setup.sql in the SQL Editor (see README → Supabase setup).'
        : `${domains.error.code ?? ''} ${domains.error.message}`.trim(),
    );
  } else if (domains.data.length === 0) {
    check(false, 'Campus email domains are seeded', 'allowed_email_domains is empty. Re-run the seed part of supabase/setup.sql or insert your domains.');
  } else {
    check(true, 'Database is set up', `campus email domains: ${domains.data.map((d) => d.domain).join(', ')}`);
  }

  // 2. The public route statistics function works for signed-out visitors.
  const routes = await client.rpc('popular_routes');
  check(!routes.error, 'Public route statistics work (popular_routes)', routes.error ? `${routes.error.code ?? ''} ${routes.error.message}`.trim() : `${routes.data.length} route group(s) so far`);

  // 3. Row Level Security: a signed-out visitor must be refused everywhere private.
  for (const table of ['profiles', 'rides', 'ride_messages', 'notifications', 'reports']) {
    const attempt = await client.from(table).select('id').limit(1);
    check(refused(attempt.error) || (!attempt.error && attempt.data.length === 0), `Signed-out visitors cannot read ${table}`, attempt.error && !refused(attempt.error) ? `${attempt.error.code ?? ''} ${attempt.error.message}` : attempt.data?.length ? 'Rows were returned! RLS is not protecting this table.' : '');
  }
  const create = await client.rpc('create_ride', { p_ride: {}, p_stops: [], p_departures: [] });
  check(refused(create.error), 'Signed-out visitors cannot create rides', create.error && !refused(create.error) ? `${create.error.code ?? ''} ${create.error.message}` : create.error ? '' : 'The call succeeded — functions are not locked down!');

  // 4. Auth settings that SmartRide's verification depends on.
  const settings = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } }).then(
    (response) => (response.ok ? response.json() : null),
    () => null,
  );
  if (!settings) {
    check(false, 'Auth settings are reachable', 'Could not read /auth/v1/settings — check the URL and key.');
  } else {
    check(Boolean(settings.external?.email), 'Email sign-up is enabled', 'Authentication → Providers → Email must be on.');
    check(
      !settings.mailer_autoconfirm,
      'Email confirmation is required (so campus verification means something)',
      settings.mailer_autoconfirm
        ? 'Authentication → Providers → Email → turn ON "Confirm email". (With it off, campus emails are never auto-verified.)'
        : '',
    );
    check(!settings.disable_signup, 'Sign-ups are allowed', settings.disable_signup ? 'Authentication → Sign In / Providers → allow new users to sign up.' : '');
  }
} catch (error) {
  check(false, 'Supabase is reachable', `${error instanceof Error ? error.message : String(error)} — check VITE_SUPABASE_URL and your connection.`);
}

finish();
