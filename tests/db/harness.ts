import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

/**
 * Runs the real Supabase migrations against an in-process Postgres (PGlite) so Row Level Security,
 * column grants and the SECURITY DEFINER functions are tested for what they actually do — not what
 * we hope they do. Supabase's own pieces (the auth schema, roles, JWT claim lookup, realtime
 * publication) are stubbed minimally below.
 */

const MIGRATIONS_DIR = fileURLToPath(new URL('../../supabase/migrations/', import.meta.url));

export const SUPABASE_STUB = `
  create schema auth;
  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    email text,
    raw_user_meta_data jsonb not null default '{}'::jsonb,
    email_confirmed_at timestamptz
  );
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  grant usage on schema auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  create publication supabase_realtime;
`;

export interface DbError {
  code: string;
  message: string;
}

export const PLACES = {
  nallagandla: { name: 'Nallagandla', lat: 17.4698, lng: 78.3085 },
  lingampally: { name: 'Lingampally', lat: 17.4930, lng: 78.3180 },
  campus: { name: 'VNRVJIET, Bachupally', lat: 17.5397, lng: 78.3866 },
} as const;

export interface RideOptions {
  /** Minutes from now until departure (default 180). */
  inMinutes?: number;
  seats?: number;
  autoAccept?: boolean;
  vehicle?: 'car' | 'bike';
  genderPolicy?: 'anyone' | 'women_only';
}

const pgArray = (values: string[]): string => `{${values.map((value) => `"${value}"`).join(',')}}`;

export type RideArgs = {
  p_ride: Record<string, unknown>;
  p_stops: Array<{ name: string; lat: number; lng: number; eta_offset_min: number }>;
  p_departures: string[];
};

/** Arguments for create_ride, shaped like the frontend sends them. Tweak fields to probe validation. */
export function rideArgs(options: RideOptions = {}): RideArgs {
  return {
    p_ride: {
      vehicle_type: options.vehicle ?? 'car',
      vehicle_label: 'White Swift',
      seats_total: options.seats ?? 3,
      auto_accept: options.autoAccept ?? false,
      smoking: 'not_allowed',
      music: 'soft',
      gender_policy: options.genderPolicy ?? 'anyone',
      notes: 'Meet at the gate',
      distance_km: 11.2,
      duration_min: 35,
      recurrence: { kind: 'none', days: [], weeks: 1 },
    },
    p_stops: [
      { ...PLACES.nallagandla, eta_offset_min: 0 },
      { ...PLACES.lingampally, eta_offset_min: 12 },
      { ...PLACES.campus, eta_offset_min: 35 },
    ],
    p_departures: [new Date(Date.now() + (options.inMinutes ?? 180) * 60_000).toISOString()],
  };
}

export class TestDb {
  private counter = 0;

  private constructor(readonly pg: PGlite) {}

  static async create(): Promise<TestDb> {
    const pg = new PGlite();
    await pg.exec(SUPABASE_STUB);
    const files = readdirSync(MIGRATIONS_DIR).filter((file) => file.endsWith('.sql')).sort();
    for (const file of files) {
      try {
        await pg.exec(readFileSync(`${MIGRATIONS_DIR}${file}`, 'utf8'));
      } catch (error) {
        throw new Error(`Migration ${file} failed: ${(error as Error).message}`, { cause: error });
      }
    }
    return new TestDb(pg);
  }

  async close(): Promise<void> {
    await this.pg.close();
  }

  /** Wipe all data between tests (cascades from auth.users) and restore production settings. */
  async reset(): Promise<void> {
    await this.pg.exec(`
      reset role;
      delete from auth.users;
      delete from public.audit_log;
      delete from public.rate_limit_events;
      delete from public.notification_outbox;
      select set_config('request.headers', '', false);
      update public.app_settings set demo_mode = false;
    `);
  }

  /** Pretend the following calls arrive from this network address (as the API proxy would report it). */
  async fromIp(ip: string): Promise<void> {
    await this.pg.query(`select set_config('request.headers', $1, false)`, [JSON.stringify({ 'cf-connecting-ip': ip })]);
  }

  /** Query as whichever role is currently active. */
  async sql<T = Record<string, unknown>>(query: string, params: unknown[] = []): Promise<T[]> {
    const result = await this.pg.query<T>(query, params);
    return result.rows;
  }

  /** Query as the database owner (what the service role / SQL editor can do). */
  async owner<T = Record<string, unknown>>(query: string, params: unknown[] = []): Promise<T[]> {
    return this.sql<T>(query, params);
  }

  /** Run `fn` as a signed-in member (RLS and grants apply). */
  async as<T>(userId: string, fn: () => Promise<T>): Promise<T> {
    await this.pg.exec(`select set_config('request.jwt.claim.sub', '${userId}', false); set role authenticated;`);
    try {
      return await fn();
    } finally {
      await this.pg.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
    }
  }

  async asAnon<T>(fn: () => Promise<T>): Promise<T> {
    await this.pg.exec(`select set_config('request.jwt.claim.sub', '', false); set role anon;`);
    try {
      return await fn();
    } finally {
      await this.pg.exec(`reset role;`);
    }
  }

  /** Call a function with named arguments (`select * from fn(a => $1, …)`), unwrapping scalar results. */
  async rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
    const keys = Object.keys(args);
    const named = keys.map((key, index) => `${key} => $${index + 1}`).join(', ');
    const params = keys.map((key) => {
      const value = args[key];
      // Arrays of plain strings are Postgres arrays (uuid[], timestamptz[]); anything else is JSON.
      if (Array.isArray(value) && value.every((item) => typeof item === 'string')) return pgArray(value);
      if (value !== null && typeof value === 'object') return JSON.stringify(value);
      return value;
    });
    const rows = await this.sql<Record<string, unknown>>(`select * from public.${fn}(${named})`, params);
    const row = rows[0];
    if (!row) return undefined as T;
    const columns = Object.keys(row);
    return (columns.length === 1 && columns[0] === fn ? row[fn] : row) as T;
  }

  /** Expect a statement to be rejected, and return the SQLSTATE + message. */
  async rejects(run: () => Promise<unknown>): Promise<DbError> {
    try {
      await run();
    } catch (error) {
      const err = error as { code?: string; message?: string };
      return { code: err.code ?? '', message: err.message ?? '' };
    }
    throw new Error('Expected the database to reject this, but it succeeded.');
  }

  /* ---------------------------------------------------------------- fixtures */

  /** Sign a member up the way Supabase Auth does; a campus address that is confirmed becomes verified. */
  async createUser(
    firstName: string,
    options: { email?: string; role?: string; confirm?: boolean; gender?: string; phone?: string; fullName?: string } = {},
  ): Promise<string> {
    const id = randomUUID();
    this.counter += 1;
    const email = options.email ?? `${firstName.toLowerCase()}${this.counter}@vnrvjiet.in`;
    const meta = {
      full_name: options.fullName ?? `${firstName} Tester`,
      role: options.role ?? 'student',
      ...(options.phone ? { phone: options.phone } : {}),
    };
    await this.pg.query('insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3::jsonb)', [id, email, JSON.stringify(meta)]);
    if (options.confirm !== false) await this.pg.query('update auth.users set email_confirmed_at = now() where id = $1', [id]);
    if (options.gender) await this.pg.query('update public.profiles set gender = $2 where id = $1', [id, options.gender]);
    return id;
  }

  async makeAdmin(userId: string): Promise<void> {
    await this.pg.query(`update public.profiles set role = 'admin', verification_status = 'verified' where id = $1`, [userId]);
    await this.pg.query(`update public.campus_verifications set status = 'verified' where user_id = $1`, [userId]);
  }

  async setDemoMode(on: boolean): Promise<void> {
    await this.pg.query('update public.app_settings set demo_mode = $1', [on]);
  }

  /** Offer a Nallagandla → campus ride through the real create_ride function. */
  async createRide(driverId: string, options: RideOptions = {}): Promise<string> {
    const ids = await this.as(driverId, () => this.rpc<string[]>('create_ride', rideArgs(options)));
    return ids[0]!;
  }

  /** Request a seat; returns the new request id (and whether it was auto-confirmed). */
  async requestRide(passengerId: string, rideId: string, seats = 1): Promise<{ requestId: string; confirmed: boolean }> {
    const result = await this.as(passengerId, () =>
      this.rpc<{ request: { id: string }; confirmed: boolean }>('request_ride', {
        p_ride_id: rideId,
        p_seats: seats,
        p_pickup: PLACES.lingampally,
        p_pickup_kind: 'stop',
        p_walk_distance_m: 120,
        p_detour_min: 2,
        p_message: 'See you there',
        p_match_score: 88,
      }),
    );
    return { requestId: result.request.id, confirmed: result.confirmed };
  }

  /** Request and have the driver accept — a confirmed passenger. */
  async joinRide(passengerId: string, driverId: string, rideId: string, seats = 1): Promise<string> {
    const { requestId, confirmed } = await this.requestRide(passengerId, rideId, seats);
    if (!confirmed) await this.as(driverId, () => this.rpc('respond_to_request', { p_request_id: requestId, p_decision: 'accept' }));
    return requestId;
  }

  async rideRow(rideId: string): Promise<Record<string, unknown>> {
    const [row] = await this.owner('select * from public.rides where id = $1', [rideId]);
    return row!;
  }
}
