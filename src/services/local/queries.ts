import type { ID } from '@/types/domain';
import type { DbShape, RideRecord } from './db';

/** People `meId` can still rate for a completed ride (driver rates passengers; passengers rate the driver). */
export function pendingRatees(d: DbShape, ride: RideRecord, meId: ID): ID[] {
  if (ride.status !== 'completed') return [];
  const rated = new Set(d.ratings.filter((r) => r.rideId === ride.id && r.raterId === meId).map((r) => r.rateeId));
  if (ride.driverId === meId) {
    return d.passengers
      .filter((p) => p.rideId === ride.id && p.status === 'dropped_off' && !rated.has(p.passengerId))
      .map((p) => p.passengerId);
  }
  const rode = d.passengers.some((p) => p.rideId === ride.id && p.passengerId === meId && p.status === 'dropped_off');
  return rode && !rated.has(ride.driverId) ? [ride.driverId] : [];
}

export function latestRequestBy(d: DbShape, rideId: ID, userId: ID) {
  return d.requests
    .filter((r) => r.rideId === rideId && r.passengerId === userId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
}
