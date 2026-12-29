import { errors } from '@/lib/errors';
import type { Actor, Decision } from '@/lib/permissions';
import { createRateLimiter, type RateLimiter } from '@/lib/rateLimit';
import type { ID, LiveLocation } from '@/types/domain';
import type { AuthSession, RealtimeTopic, Unsubscribe } from '@/types/api';
import { LocalRealtime } from './bus';
import { LocalDatabase, type DbShape, type ProfileRecord, type StorageLike } from './db';
import { createViews, type Views } from './views';

export type Emit = (topic: RealtimeTopic, extra?: { location?: LiveLocation }) => void;

export interface DemoFlags {
  networkFailure: boolean;
  bots: boolean;
}

/**
 * Remembers who is signed in. The id lives in sessionStorage so two tabs can be signed in as
 * different people (driver and passenger) at once; the last id is mirrored to localStorage so a
 * brand-new tab or a browser restart resumes the previous session.
 */
export class SessionStore {
  private readonly listeners = new Set<(session: AuthSession | null) => void>();

  constructor(
    private readonly tab: StorageLike,
    private readonly persistent: StorageLike,
    private readonly key: string,
  ) {}

  get(): ID | null {
    const own = this.tab.getItem(this.key);
    if (own) return own;
    const last = this.persistent.getItem(`${this.key}.last`);
    if (last) this.tab.setItem(this.key, last);
    return last;
  }

  set(userId: ID): void {
    this.tab.setItem(this.key, userId);
    this.persistent.setItem(`${this.key}.last`, userId);
    this.emit();
  }

  clear(): void {
    this.tab.removeItem(this.key);
    this.persistent.removeItem(`${this.key}.last`);
    this.emit();
  }

  onChange(listener: (session: AuthSession | null) => void): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const userId = this.tab.getItem(this.key);
    this.listeners.forEach((listener) => listener(userId ? { userId } : null));
  }
}

export interface LocalContext {
  db: Pick<LocalDatabase, 'read' | 'write' | 'reset'>;
  realtime: Pick<LocalRealtime, 'emit'>;
  limiter: RateLimiter;
  session: SessionStore;
  flags: DemoFlags;
  setFlags(next: Partial<DemoFlags>): void;
  now(): Date;
  /** Simulated network round-trip (and optional failure) at the start of every call. */
  gate(): Promise<void>;
  /** Read inside a consistent snapshot with views and the signed-in actor (if any). */
  query<T>(fn: (ctx: { d: DbShape; v: Views; me: ProfileRecord | null; actor: Actor | null }) => T): T;
  /** Write and then publish realtime events once the data is persisted. */
  mutate<T>(
    fn: (ctx: { d: DbShape; me: ProfileRecord | null; actor: Actor | null; emit: Emit; now: Date }) => T,
  ): T;
  requireMe(): ID;
  sleep(ms: number): Promise<void>;
}

export interface ContextOptions {
  db: Pick<LocalDatabase, 'read' | 'write' | 'reset'>;
  realtime: Pick<LocalRealtime, 'emit'>;
  session: SessionStore;
  flagStorage: StorageLike;
  flagKey: string;
  latencyMs: number;
  clock?: () => Date;
}

export function createContext(options: ContextOptions): LocalContext {
  const { db, realtime, session, flagStorage, flagKey } = options;
  const limiter = createRateLimiter();
  const clock = options.clock ?? (() => new Date());

  let flags: DemoFlags = { networkFailure: false, bots: true };
  try {
    const stored = flagStorage.getItem(flagKey);
    if (stored) flags = { ...flags, ...(JSON.parse(stored) as Partial<DemoFlags>) };
  } catch {
    // ignore unreadable flags
  }

  const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

  const resolveMe = (d: DbShape): { me: ProfileRecord | null; actor: Actor | null; v: Views } => {
    const v = createViews(d);
    const userId = session.get();
    const me = userId ? (v.profileMap.get(userId) ?? null) : null;
    return { me, actor: me ? v.actorOf(me) : null, v };
  };

  const context: LocalContext = {
    db,
    realtime,
    limiter,
    session,
    get flags() {
      return flags;
    },
    setFlags(next) {
      flags = { ...flags, ...next };
      try {
        flagStorage.setItem(flagKey, JSON.stringify(flags));
      } catch {
        // non-fatal
      }
    },
    now: clock,
    async gate() {
      if (options.latencyMs > 0) await sleep(options.latencyMs * (0.6 + Math.random() * 0.8));
      if (flags.networkFailure) throw errors.network();
    },
    query(fn) {
      return db.read((d) => {
        const { me, actor, v } = resolveMe(d);
        return fn({ d, v, me, actor });
      });
    },
    mutate(fn) {
      const queued: Array<{ topic: RealtimeTopic; extra?: { location?: LiveLocation } }> = [];
      const result = db.write((d) => {
        const { me, actor } = resolveMe(d);
        return fn({
          d,
          me,
          actor,
          now: clock(),
          emit: (topic, extra) => {
            queued.push({ topic, extra });
          },
        });
      });
      for (const event of queued) realtime.emit(event.topic, event.extra);
      return result;
    },
    requireMe() {
      const userId = session.get();
      if (!userId) throw errors.unauthenticated();
      return userId;
    },
    sleep,
  };
  return context;
}

export const forbid = (decision: Decision) => errors.forbidden(decision.reason);
