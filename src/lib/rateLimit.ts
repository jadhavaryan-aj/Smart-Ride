import { errors } from './errors';

export interface RateLimitRule {
  max: number;
  windowMs: number;
}

export interface RateLimitResult {
  ok: boolean;
  remaining: number;
  retryAfterMs: number;
}

/**
 * Sliding-window rate limiter behind a tiny interface. The in-memory implementation is
 * used by the demo backend and as a client-side guard. In production the authoritative
 * limit belongs server-side (see the trigger-based limits in supabase/migrations) —
 * swap `createRateLimiter` for an Edge Function / Redis implementation without
 * touching call sites.
 */
export interface RateLimiter {
  check(key: string, rule: RateLimitRule, now?: number): RateLimitResult;
  /** Throws an ApiError('rate_limited') when the rule is exceeded. */
  assert(key: string, rule: RateLimitRule, now?: number): void;
  reset(key?: string): void;
}

export function createRateLimiter(): RateLimiter {
  const hits = new Map<string, number[]>();

  const check = (key: string, rule: RateLimitRule, now: number = Date.now()): RateLimitResult => {
    const windowStart = now - rule.windowMs;
    const recent = (hits.get(key) ?? []).filter((timestamp) => timestamp > windowStart);
    if (recent.length >= rule.max) {
      hits.set(key, recent);
      return { ok: false, remaining: 0, retryAfterMs: Math.max(0, recent[0]! + rule.windowMs - now) };
    }
    recent.push(now);
    hits.set(key, recent);
    return { ok: true, remaining: rule.max - recent.length, retryAfterMs: 0 };
  };

  return {
    check,
    assert(key, rule, now) {
      const result = check(key, rule, now);
      if (!result.ok) throw errors.rateLimited(result.retryAfterMs);
    },
    reset(key) {
      if (key) hits.delete(key);
      else hits.clear();
    },
  };
}

/** Shared client-side limiter for UI-level guards. */
export const clientRateLimiter = createRateLimiter();
