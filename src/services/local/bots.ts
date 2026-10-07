import { ACTIVE_RIDE_STATUSES } from '@/types/domain';
import type { ID, Message } from '@/types/domain';
import { APPROACH_DISTANCE_M, ARRIVING_DISTANCE_M, buildLivePath, liveSnapshot } from '@/lib/liveRoute';
import { polylineLengthM } from '@/lib/geo';
import { deriveRide } from '@/lib/rides';
import { uid } from '@/utils/ids';
import {
  acceptRequest,
  applyRideStatus,
  firstNameOf,
  pushNotification,
  rejectRequest,
  sendStartingSoonReminders,
} from './actions';
import { publishLocation } from './community';
import type { Emit, LocalContext } from './context';
import type { BotTask, DbShape, ProfileRecord, StorageLike } from './db';
import { PERSONA_USER_IDS } from './seed';

/**
 * Demo bots. Every seeded member that is not one of the human-driven demo personas is
 * "simulated": they accept ride requests, answer chat messages and drive their rides, so one
 * person exploring the app can experience both sides of the marketplace. Nothing here runs
 * against a real backend — it exists only inside the demo adapter.
 */

export const isBotUser = (profile: Pick<ProfileRecord, 'id' | 'isDemo'>): boolean =>
  profile.isDemo && !PERSONA_USER_IDS.has(profile.id);

/** Simulated driving speed. 60 m/s turns a 20 km commute into roughly five minutes of watching. */
const SIM_SPEED_MPS = 60;
const SIM_ARRIVING_SPEED_MPS = 22;
const TICK_MS = 2_000;

export function scheduleAutoReply(
  d: DbShape,
  now: Date,
  input: { rideId: ID; threadUserId: ID; senderId: ID; prompt: string; routeText: string },
): void {
  const pending = d.botTasks.some(
    (task) => task.kind === 'auto_reply' && task.rideId === input.rideId && task.threadUserId === input.threadUserId,
  );
  if (pending) return;
  d.botTasks.push({
    id: uid(),
    kind: 'auto_reply',
    dueAt: new Date(now.getTime() + 2_500 + Math.random() * 2_000).toISOString(),
    rideId: input.rideId,
    threadUserId: input.threadUserId,
    senderId: input.senderId,
    prompt: input.prompt,
  });
}

function pickReply(prompt: string, pickupName: string, vehicleLabel: string): string {
  const text = prompt.toLowerCase();
  if (/late|delay|wait|stuck|traffic/.test(text)) return 'No worries — I can wait a few minutes. Just let me know when you are close.';
  if (/thank|thanks|cheers/.test(text)) return 'Anytime! See you on the ride.';
  if (/where|pick|stop|point|gate|meet/.test(text)) return `I’ll be at ${pickupName} — look for the ${vehicleLabel}.`;
  if (/time|when|leave|depart/.test(text)) return 'Departure is on schedule. I’ll message if anything changes.';
  if (/pay|cash|upi|cost|fare|contribution/.test(text)) return 'There is nothing to pay — the ride is free. See you at the pickup!';
  return 'Sounds good! See you at the pickup point.';
}

function runTask(d: DbShape, emit: Emit, now: Date, task: BotTask): void {
  if (task.kind === 'accept_request') {
    const request = d.requests.find((r) => r.id === task.requestId);
    const ride = request ? d.rides.find((r) => r.id === request.rideId) : undefined;
    if (!request || !ride || request.status !== 'pending' || ride.status !== 'scheduled') return;
    try {
      acceptRequest(d, emit, now, ride, request);
    } catch {
      rejectRequest(d, emit, now, ride, request);
    }
    return;
  }

  const ride = d.rides.find((r) => r.id === task.rideId);
  if (!ride || !task.senderId || !task.threadUserId) return;
  const recipientId = task.senderId === ride.driverId ? task.threadUserId : ride.driverId;
  const pickup = ride.stops[0]!.name;
  const reply: Message = {
    id: uid(),
    rideId: ride.id,
    threadUserId: task.threadUserId,
    senderId: task.senderId,
    body: pickReply(task.prompt ?? '', pickup, ride.vehicleLabel),
    createdAt: now.toISOString(),
    readBy: [task.senderId],
    isAutoReply: true,
  };
  d.messages.push(reply);
  pushNotification(d, emit, now, {
    userId: recipientId,
    type: 'new_message',
    title: `New message from ${firstNameOf(d, task.senderId)}`,
    body: reply.body.slice(0, 120),
    data: { rideId: ride.id, threadUserId: task.threadUserId },
  });
  emit({ type: 'thread', rideId: ride.id, threadUserId: task.threadUserId });
  emit({ type: 'inbox', userId: recipientId });
}

function simulateRide(d: DbShape, emit: Emit, now: Date, rideId: ID): void {
  const ride = d.rides.find((r) => r.id === rideId);
  if (!ride) return;
  const path = buildLivePath(deriveRide(ride));
  const total = polylineLengthM(path);
  const live = d.live.find((l) => l.rideId === ride.id);
  let progress = live?.progressM ?? 0;
  const elapsed = live ? Math.min(10, Math.max(0, (now.getTime() - new Date(live.updatedAt).getTime()) / 1000)) : TICK_MS / 1000;
  const sinceChange = (now.getTime() - new Date(ride.updatedAt).getTime()) / 1000;

  switch (ride.status) {
    case 'driver_arriving':
      progress = Math.min(APPROACH_DISTANCE_M, progress + SIM_SPEED_MPS * elapsed);
      if (progress >= APPROACH_DISTANCE_M && sinceChange > 4) applyRideStatus(d, emit, now, ride, 'boarding');
      break;
    case 'boarding':
      progress = APPROACH_DISTANCE_M;
      if (sinceChange > 8) applyRideStatus(d, emit, now, ride, 'started');
      break;
    case 'started':
      if (sinceChange > 3) applyRideStatus(d, emit, now, ride, 'in_progress');
      break;
    case 'in_progress':
      progress += SIM_SPEED_MPS * elapsed;
      if (total - progress <= ARRIVING_DISTANCE_M) applyRideStatus(d, emit, now, ride, 'arriving');
      break;
    case 'arriving':
      progress = Math.min(total, progress + SIM_ARRIVING_SPEED_MPS * elapsed);
      if (total - progress <= 20 && sinceChange > 6) {
        applyRideStatus(d, emit, now, ride, 'completed');
        progress = total;
      }
      break;
    default:
      return;
  }
  const snapshot = liveSnapshot(path, progress, ride.vehicleType, now);
  publishLocation(d, emit, now, ride.id, { ...snapshot, source: 'simulated' });
}

export interface BotRunOptions {
  /**
   * When provided, simulated rides only advance while one of their participants is signed in
   * somewhere — so the seeded live ride is still in progress when you finally log in to watch it.
   */
  activeUserIds?: ReadonlySet<ID>;
}

/** One scheduler tick. Cheap read first, so an idle tick never rewrites the stored database. */
export function runBotsOnce(ctx: LocalContext, options: BotRunOptions = {}): void {
  const now = ctx.now();
  const nowIso = now.toISOString();
  const work = ctx.query(({ d, v }) => {
    const dueTasks = ctx.flags.bots ? d.botTasks.filter((task) => task.dueAt <= nowIso).map((task) => task.id) : [];
    const rides = ctx.flags.bots
      ? d.rides
          .filter((ride) => ACTIVE_RIDE_STATUSES.includes(ride.status))
          .filter((ride) => {
            const driver = v.profileMap.get(ride.driverId);
            return driver ? isBotUser(driver) : false;
          })
          .filter((ride) => {
            const active = options.activeUserIds;
            if (!active) return true;
            return d.passengers.some((p) => p.rideId === ride.id && ['confirmed', 'boarded'].includes(p.status) && active.has(p.passengerId));
          })
          .map((ride) => ride.id)
      : [];
    const soon = d.rides.some((ride) => {
      if (ride.status !== 'scheduled') return false;
      const departure = new Date(ride.departAt).getTime();
      return departure >= now.getTime() && departure <= now.getTime() + 30 * 60_000;
    });
    return { dueTasks, rides, soon };
  });
  if (work.dueTasks.length === 0 && work.rides.length === 0 && !work.soon) return;

  ctx.mutate(({ d, emit }) => {
    if (work.dueTasks.length > 0) {
      const due = d.botTasks.filter((task) => work.dueTasks.includes(task.id));
      d.botTasks = d.botTasks.filter((task) => !work.dueTasks.includes(task.id));
      for (const task of due) runTask(d, emit, now, task);
    }
    for (const rideId of work.rides) simulateRide(d, emit, now, rideId);
    if (work.soon) sendStartingSoonReminders(d, emit, now);
  });
}

/**
 * Runs the scheduler. Only one tab per browser acts as leader so two open tabs do not
 * double-step a simulated ride.
 */
export function startBotLoop(ctx: LocalContext, storage: StorageLike, intervalMs = TICK_MS): () => void {
  const tabId = uid();
  const key = 'smartride.demo.botLeader';
  const activeKey = 'smartride.demo.activeUsers';
  const timer = setInterval(() => {
    const current = Date.now();
    // Every tab announces who is signed in; the leader simulates rides for those people only.
    let active: Record<string, number>;
    try {
      active = JSON.parse(storage.getItem(activeKey) ?? '{}') as Record<string, number>;
      const me = ctx.session.get();
      if (me) active[me] = current;
      for (const id of Object.keys(active)) if (current - active[id]! > intervalMs * 5) delete active[id];
      storage.setItem(activeKey, JSON.stringify(active));
    } catch {
      active = {};
    }
    try {
      const leader = JSON.parse(storage.getItem(key) ?? 'null') as { tab: string; ts: number } | null;
      if (leader && leader.tab !== tabId && current - leader.ts < intervalMs * 3) return;
      storage.setItem(key, JSON.stringify({ tab: tabId, ts: current }));
    } catch {
      // storage unavailable — run anyway; there is nobody else to coordinate with
    }
    try {
      runBotsOnce(ctx, { activeUserIds: new Set(Object.keys(active)) });
    } catch {
      // A failed tick must never take the app down; the next tick starts clean.
    }
  }, intervalMs);
  return () => clearInterval(timer);
}
