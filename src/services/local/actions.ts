import { pluralize } from '@/utils/format';
import { uid } from '@/utils/ids';
import { buildLivePath, liveSnapshot } from '@/lib/liveRoute';
import { deriveRide } from '@/lib/rides';
import { formatDateTime, formatTime } from '@/lib/time';
import type {
  AppNotification,
  ID,
  NotificationData,
  NotificationType,
  Rating,
  RidePassenger,
  RideRequest,
  RideStatus,
} from '@/types/domain';
import type { DbShape, RideRecord } from './db';
import type { Emit } from './context';

/**
 * Shared state-changing helpers. Both user-initiated service calls and the demo bots go
 * through these so side effects (notifications, seat accounting, events) stay consistent —
 * the same invariants the SQL functions enforce in the Supabase backend.
 */

export function pushNotification(
  d: DbShape,
  emit: Emit,
  now: Date,
  input: { userId: ID; type: NotificationType; title: string; body: string; data?: NotificationData },
): AppNotification {
  const notification: AppNotification = {
    id: uid(),
    userId: input.userId,
    type: input.type,
    title: input.title,
    body: input.body,
    data: input.data ?? {},
    readAt: null,
    createdAt: now.toISOString(),
  };
  d.notifications.push(notification);
  emit({ type: 'notifications', userId: input.userId });
  return notification;
}

const nameOf = (d: DbShape, userId: ID): string => d.profiles.find((p) => p.id === userId)?.fullName ?? 'Someone';

export const firstNameOf = (d: DbShape, userId: ID): string => nameOf(d, userId).replace(/^(dr|prof)\.?\s+/i, '').split(' ')[0] ?? 'Someone';

export function routeLabel(ride: RideRecord): string {
  const origin = ride.stops.find((s) => s.kind === 'origin');
  const destination = ride.stops.find((s) => s.kind === 'destination');
  return `${origin?.name ?? 'Origin'} → ${destination?.name ?? 'Destination'}`;
}

export function whenLabel(ride: RideRecord, now: Date): string {
  return formatDateTime(ride.departAt, now);
}

/** Seats currently held by confirmed/boarded passengers. */
export function seatsHeld(d: DbShape, rideId: ID): number {
  return d.passengers
    .filter((p) => p.rideId === rideId && ['confirmed', 'boarded', 'dropped_off'].includes(p.status))
    .reduce((sum, p) => sum + p.seats, 0);
}

export function refreshRideEvents(emit: Emit, rideId: ID): void {
  emit({ type: 'ride', rideId });
  emit({ type: 'rides' });
}

/** Accept a pending request: seat accounting, passenger record, notifications. Caller checked permissions. */
export function acceptRequest(
  d: DbShape,
  emit: Emit,
  now: Date,
  ride: RideRecord,
  request: RideRequest,
): RidePassenger {
  const free = ride.seatsTotal - seatsHeld(d, ride.id);
  if (request.seats > free) {
    throw new Error('NO_SEATS');
  }
  request.status = 'accepted';
  request.respondedAt = now.toISOString();
  request.updatedAt = request.respondedAt;

  const passenger: RidePassenger = {
    id: uid(),
    rideId: ride.id,
    passengerId: request.passengerId,
    requestId: request.id,
    seats: request.seats,
    pickup: request.pickup,
    dropoff: request.dropoff,
    status: 'confirmed',
    joinedAt: now.toISOString(),
  };
  d.passengers.push(passenger);
  ride.seatsTaken = seatsHeld(d, ride.id);
  ride.updatedAt = now.toISOString();

  pushNotification(d, emit, now, {
    userId: request.passengerId,
    type: 'ride_accepted',
    title: 'Ride confirmed',
    body: `${firstNameOf(d, ride.driverId)} accepted your request for ${routeLabel(ride)} at ${formatTime(ride.departAt)}.`,
    data: { rideId: ride.id, requestId: request.id },
  });
  pushNotification(d, emit, now, {
    userId: ride.driverId,
    type: 'passenger_joined',
    title: 'Passenger confirmed',
    body: `${firstNameOf(d, request.passengerId)} joined your ${formatTime(ride.departAt)} ride (${pluralize(request.seats, 'seat')}).`,
    data: { rideId: ride.id, requestId: request.id },
  });
  expireIfFull(d, emit, now, ride);
  refreshRideEvents(emit, ride.id);
  emit({ type: 'inbox', userId: request.passengerId });
  return passenger;
}

/** Once a ride is full, remaining pending requests can no longer be honoured. */
export function expireIfFull(d: DbShape, emit: Emit, now: Date, ride: RideRecord): void {
  if (ride.seatsTotal - seatsHeld(d, ride.id) > 0) return;
  for (const request of d.requests) {
    if (request.rideId !== ride.id || request.status !== 'pending') continue;
    request.status = 'expired';
    request.respondedAt = now.toISOString();
    request.updatedAt = request.respondedAt;
    pushNotification(d, emit, now, {
      userId: request.passengerId,
      type: 'ride_rejected',
      title: 'Ride filled up',
      body: `The ${formatTime(ride.departAt)} ride on ${routeLabel(ride)} is now full.`,
      data: { rideId: ride.id, requestId: request.id },
    });
  }
}

export function rejectRequest(d: DbShape, emit: Emit, now: Date, ride: RideRecord, request: RideRequest): void {
  request.status = 'rejected';
  request.respondedAt = now.toISOString();
  request.updatedAt = request.respondedAt;
  pushNotification(d, emit, now, {
    userId: request.passengerId,
    type: 'ride_rejected',
    title: 'Request declined',
    body: `${firstNameOf(d, ride.driverId)} couldn’t take you on the ${formatTime(ride.departAt)} ride. Try another match.`,
    data: { rideId: ride.id, requestId: request.id },
  });
  emit({ type: 'ride', rideId: ride.id });
}

/** Cancel a ride and everyone's stake in it. Used by drivers and by suspensions. */
export function cancelRideRecord(
  d: DbShape,
  emit: Emit,
  now: Date,
  ride: RideRecord,
  reason: string | null,
  notifyDriver = false,
): void {
  ride.status = 'cancelled';
  ride.cancelReason = reason;
  ride.updatedAt = now.toISOString();
  for (const passenger of d.passengers) {
    if (passenger.rideId !== ride.id || !['confirmed', 'boarded'].includes(passenger.status)) continue;
    passenger.status = 'cancelled';
    pushNotification(d, emit, now, {
      userId: passenger.passengerId,
      type: 'ride_cancelled',
      title: 'Ride cancelled',
      body: `${firstNameOf(d, ride.driverId)} cancelled the ${formatTime(ride.departAt)} ride on ${routeLabel(ride)}.${reason ? ` Reason: ${reason}` : ''}`,
      data: { rideId: ride.id },
    });
  }
  for (const request of d.requests) {
    if (request.rideId !== ride.id || request.status !== 'pending') continue;
    request.status = 'cancelled';
    request.respondedAt = now.toISOString();
    request.updatedAt = request.respondedAt;
    pushNotification(d, emit, now, {
      userId: request.passengerId,
      type: 'ride_cancelled',
      title: 'Ride cancelled',
      body: `The ${formatTime(ride.departAt)} ride on ${routeLabel(ride)} was cancelled.`,
      data: { rideId: ride.id },
    });
  }
  ride.seatsTaken = 0;
  if (notifyDriver) {
    pushNotification(d, emit, now, {
      userId: ride.driverId,
      type: 'ride_cancelled',
      title: 'Ride cancelled',
      body: `Your ${formatTime(ride.departAt)} ride on ${routeLabel(ride)} was cancelled.`,
      data: { rideId: ride.id },
    });
  }
  refreshRideEvents(emit, ride.id);
}

export function completeRideRecord(d: DbShape, emit: Emit, now: Date, ride: RideRecord): void {
  ride.status = 'completed';
  ride.updatedAt = now.toISOString();
  const participants: ID[] = [ride.driverId];
  for (const passenger of d.passengers) {
    if (passenger.rideId !== ride.id || !['confirmed', 'boarded'].includes(passenger.status)) continue;
    passenger.status = 'dropped_off';
    participants.push(passenger.passengerId);
  }
  for (const userId of participants) {
    pushNotification(d, emit, now, {
      userId,
      type: 'ride_completed',
      title: 'How was your ride?',
      body: `Rate your ${routeLabel(ride)} ride to help keep SmartRide trustworthy.`,
      data: { rideId: ride.id },
    });
  }
  refreshRideEvents(emit, ride.id);
}

export function recomputeRating(d: DbShape, userId: ID): void {
  const profile = d.profiles.find((p) => p.id === userId);
  if (!profile) return;
  const received = d.ratings.filter((r: Rating) => r.rateeId === userId);
  profile.ratingCount = received.length;
  profile.ratingAvg = received.length
    ? Math.round((received.reduce((sum, r) => sum + r.stars, 0) / received.length) * 100) / 100
    : 0;
}

export function appendAudit(d: DbShape, now: Date, actorId: ID, action: string, targetId: ID | null, detail: string | null): void {
  d.audit.push({ id: uid(), actorId, action, targetId, detail, createdAt: now.toISOString() });
  if (d.audit.length > 500) d.audit.splice(0, d.audit.length - 500);
}

/**
 * Move a ride to its next lifecycle stage and fire the side effects passengers care about.
 * Shared by the driver's "next step" button and the demo bots so both behave identically.
 */
export function applyRideStatus(d: DbShape, emit: Emit, now: Date, ride: RideRecord, status: RideStatus): void {
  ride.status = status;
  ride.updatedAt = now.toISOString();
  const passengerIds = [
    ...new Set(
      d.passengers
        .filter((p) => p.rideId === ride.id && ['confirmed', 'boarded', 'dropped_off'].includes(p.status))
        .map((p) => p.passengerId),
    ),
  ];
  const notifyPassengers = (title: string, body: string) => {
    for (const userId of passengerIds) {
      pushNotification(d, emit, now, { userId, type: 'driver_approaching', title, body, data: { rideId: ride.id } });
    }
  };

  switch (status) {
    case 'driver_arriving': {
      const path = buildLivePath(deriveRide(ride));
      const snapshot = liveSnapshot(path, 0, ride.vehicleType, now);
      d.live = d.live.filter((l) => l.rideId !== ride.id);
      d.live.push({ rideId: ride.id, ...snapshot, source: 'simulated', updatedAt: now.toISOString() });
      notifyPassengers('Your driver is on the way', `${routeLabel(ride)} — track the ride live.`);
      emit({ type: 'live', rideId: ride.id });
      break;
    }
    case 'boarding':
      notifyPassengers('Your driver has arrived', 'Head to the pickup point and check the vehicle before boarding.');
      break;
    case 'started':
      for (const passenger of d.passengers) {
        if (passenger.rideId === ride.id && passenger.status === 'confirmed') passenger.status = 'boarded';
      }
      break;
    case 'completed':
      completeRideRecord(d, emit, now, ride);
      return;
    default:
      break;
  }
  refreshRideEvents(emit, ride.id);
}

/** One reminder per participant for rides leaving within the next half hour. */
export function sendStartingSoonReminders(d: DbShape, emit: Emit, now: Date): boolean {
  let sent = false;
  const horizon = now.getTime() + 30 * 60_000;
  for (const ride of d.rides) {
    if (ride.status !== 'scheduled') continue;
    const departure = new Date(ride.departAt).getTime();
    if (departure < now.getTime() || departure > horizon) continue;
    const people = new Set<ID>([
      ride.driverId,
      ...d.passengers.filter((p) => p.rideId === ride.id && p.status === 'confirmed').map((p) => p.passengerId),
    ]);
    for (const userId of people) {
      const already = d.notifications.some((n) => n.userId === userId && n.type === 'ride_starting_soon' && n.data.rideId === ride.id);
      if (already) continue;
      pushNotification(d, emit, now, {
        userId,
        type: 'ride_starting_soon',
        title: 'Ride starting soon',
        body: `${routeLabel(ride)} departs at ${formatTime(ride.departAt)}.`,
        data: { rideId: ride.id },
      });
      sent = true;
    }
  }
  return sent;
}
