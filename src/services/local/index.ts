import type { SmartRideApi } from '@/types/api';
import { createAdminService } from './admin';
import { createAuthService } from './auth';
import { runBotsOnce, startBotLoop } from './bots';
import { LocalRealtime } from './bus';
import {
  createLiveService,
  createNotificationService,
  createRatingService,
  createReportService,
  createSafetyService,
} from './community';
import { SessionStore, createContext } from './context';
import { LocalDatabase, MemoryStorage, browserStorage, type StorageLike } from './db';
import { createDemoControls } from './demo';
import { createMessageService } from './messages';
import { createProfileService, createVerificationService } from './profiles';
import { createRequestService } from './requests';
import { createRideService } from './rides';
import { buildSeed, needsRollForward, rollForwardDemoRides } from './seed';

export interface LocalApiOptions {
  /** Where the demo database lives. Defaults to localStorage (falls back to memory). */
  storage?: StorageLike;
  /** Per-tab session storage. Defaults to sessionStorage (falls back to memory). */
  sessionStorage?: StorageLike;
  namespace?: string;
  /** Simulated network latency in ms. 0 disables. */
  latencyMs?: number;
  clock?: () => Date;
  /** Run the demo scheduler (simulated drivers, reminders). Disable in tests that drive it manually. */
  startScheduler?: boolean;
}

export type LocalSmartRideApi = SmartRideApi & {
  dispose(): void;
  /** Run one scheduler pass immediately (simulated drivers, reminders). Used by tests and demos. */
  tick(): void;
};

/**
 * The demo backend: a complete implementation of the SmartRide API that persists to the
 * browser. It enforces the same rules (permissions, validation, rate limits, seat accounting)
 * a real server would, so every screen exercises real behaviour — not canned responses.
 */
export function createLocalApi(options: LocalApiOptions = {}): LocalSmartRideApi {
  const namespace = options.namespace ?? 'smartride.demo';
  const clock = options.clock ?? (() => new Date());
  const storage = options.storage ?? browserStorage('local');
  const tabStorage = options.sessionStorage ?? (options.storage ? new MemoryStorage() : browserStorage('session'));

  const db = new LocalDatabase(storage, `${namespace}.db`, () => buildSeed(clock()));
  if (db.read((d) => needsRollForward(d, clock()))) db.write((d) => rollForwardDemoRides(d, clock()));

  const realtime = new LocalRealtime(namespace);
  const ctx = createContext({
    db,
    realtime,
    session: new SessionStore(tabStorage, storage, `${namespace}.session`),
    flagStorage: storage,
    flagKey: `${namespace}.flags`,
    latencyMs: options.latencyMs ?? 0,
    clock,
  });

  const stopScheduler = options.startScheduler === false ? () => undefined : startBotLoop(ctx, storage);

  return {
    mode: 'demo',
    ...services(ctx),
    realtime,
    demo: createDemoControls(ctx),
    tick: () => runBotsOnce(ctx),
    dispose() {
      stopScheduler();
      realtime.close();
    },
  };
}

export function services(ctx: ReturnType<typeof createContext>) {
  return {
    auth: createAuthService(ctx),
    profiles: createProfileService(ctx),
    verification: createVerificationService(ctx),
    rides: createRideService(ctx),
    requests: createRequestService(ctx),
    messages: createMessageService(ctx),
    notifications: createNotificationService(ctx),
    ratings: createRatingService(ctx),
    reports: createReportService(ctx),
    safety: createSafetyService(ctx),
    live: createLiveService(ctx),
    admin: createAdminService(ctx),
  };
}
