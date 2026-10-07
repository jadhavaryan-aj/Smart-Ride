// @vitest-environment node
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';
import { BUNDLE_PATH, buildBundle } from '../../scripts/bundle-sql.mjs';
import { SUPABASE_STUB } from './harness';

/**
 * supabase/setup.sql is what a person pastes into the Supabase SQL Editor, so it has to be exactly the
 * migrations + seed, apply cleanly on a fresh project, and refuse to run twice.
 */
describe('supabase/setup.sql', () => {
  const bundle = buildBundle();

  it('is up to date with the migrations and seed (run `npm run db:bundle` if this fails)', () => {
    expect(readFileSync(BUNDLE_PATH, 'utf8').replace(/\r\n/g, '\n')).toBe(bundle);
  });

  it('applies cleanly to a fresh database in one go, and seeds the campus domains', async () => {
    const pg = new PGlite();
    await pg.exec(SUPABASE_STUB);
    await pg.exec(bundle);
    const domains = await pg.query<{ domain: string }>('select domain from public.allowed_email_domains order by domain');
    expect(domains.rows.map((row) => row.domain)).toEqual(['vnrvjiet.ac.in', 'vnrvjiet.in']);
    const tables = await pg.query<{ n: number }>(`select count(*)::int as n from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`);
    expect(tables.rows[0]!.n).toBeGreaterThanOrEqual(15);
    await pg.close();
  }, 60_000);

  it('refuses to run a second time, and changes nothing when it does', async () => {
    const pg = new PGlite();
    await pg.exec(SUPABASE_STUB);
    await pg.exec(bundle);
    await pg.exec(`insert into public.allowed_email_domains (domain) values ('extra.example')`);
    await expect(pg.exec(bundle)).rejects.toThrow(/already installed/i);
    const domains = await pg.query<{ domain: string }>('select domain from public.allowed_email_domains order by domain');
    expect(domains.rows.map((row) => row.domain)).toContain('extra.example');
    await pg.close();
  }, 60_000);
});
