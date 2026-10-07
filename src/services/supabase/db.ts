import type { PostgrestError, SupabaseClient } from '@supabase/supabase-js';
import { errors } from '@/lib/errors';
import type { RateLimiter } from '@/lib/rateLimit';
import type { PublicProfile, RideListing } from '@/types/domain';
import { toApiError } from './errors';
import { formerMember, toListing, toPublicProfile, type PublicProfileRow, type RideRow } from './rows';

/** Everything a service needs from the adapter. */
export interface SupabaseContext {
  client: SupabaseClient;
  /** Id of the signed-in member, or an `unauthenticated` ApiError. */
  requireUserId(): Promise<string>;
  /** Courtesy limiter; the database enforces the real limits (see triggers in the migrations). */
  limiter: RateLimiter;
}

interface Result<T> {
  data: T | null;
  error: PostgrestError | null;
  count?: number | null;
}

/**
 * Await a PostgREST query and convert failures into safe ApiErrors. The result type is stated by the
 * caller (`unwrap<RideRow[]>(…)`): without generated database types supabase-js guesses every embedded
 * relation is an array, which is wrong for the many-to-one embeds used here.
 */
export async function unwrap<T>(query: PromiseLike<unknown>): Promise<T> {
  const { data, error } = (await query) as Result<T>;
  if (error) throw toApiError(error);
  return data as T;
}

export async function unwrapPage<T>(query: PromiseLike<unknown>): Promise<{ rows: T[]; count: number }> {
  const { data, error, count } = (await query) as Result<T[]>;
  if (error) throw toApiError(error);
  const rows = data ?? [];
  return { rows, count: count ?? rows.length };
}

export async function unwrapCount(query: PromiseLike<unknown>): Promise<number> {
  const { error, count } = (await query) as Result<unknown>;
  if (error) throw toApiError(error);
  return count ?? 0;
}

export function rpc<T = void>(client: SupabaseClient, fn: string, args?: Record<string, unknown>): Promise<T> {
  return unwrap<T>(client.rpc(fn, args));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID.test(value);
}

/** Reject malformed ids up front so a bad URL reads as "not found" rather than a database error. */
export function assertUuid(value: string, what: string): void {
  if (!isUuid(value)) throw errors.notFound(what);
}

export function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export function unique<T>(items: readonly T[]): T[] {
  return [...new Set(items)];
}

/** Keep user-typed text out of PostgREST filter syntax (commas, parentheses and wildcards have meaning there). */
export function filterText(raw: string): string {
  return raw.replace(/[,()*%\\"'`:;]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
}

/* ------------------------------------------------------------------ loaders */

export const RIDE_SELECT = '*, ride_stops(*)';

const ID_CHUNK = 80;

/** Public profiles by id. Members the view no longer exposes (suspended, removed) are simply absent. */
export async function fetchProfiles(ctx: SupabaseContext, ids: readonly string[]): Promise<Map<string, PublicProfile>> {
  const map = new Map<string, PublicProfile>();
  for (const part of chunks(unique(ids), ID_CHUNK)) {
    const rows = await unwrap<PublicProfileRow[]>(ctx.client.from('public_profiles').select('*').in('id', part));
    for (const row of rows) map.set(row.id, toPublicProfile(row));
  }
  return map;
}

export async function fetchRideRows(ctx: SupabaseContext, ids: readonly string[]): Promise<RideRow[]> {
  const rows: RideRow[] = [];
  for (const part of chunks(unique(ids), ID_CHUNK)) {
    rows.push(...(await unwrap<RideRow[]>(ctx.client.from('rides').select(RIDE_SELECT).in('id', part))));
  }
  return rows;
}

export async function toListings(ctx: SupabaseContext, rows: readonly RideRow[]): Promise<RideListing[]> {
  const profiles = await fetchProfiles(ctx, rows.map((row) => row.driver_id));
  return rows.map((row) => toListing(row, profiles.get(row.driver_id) ?? formerMember(row.driver_id)));
}
