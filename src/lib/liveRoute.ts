import type { LatLng, RideStop, VehicleType } from '@/types/domain';
import { bearingDegrees, destinationPoint, pointAtDistance, polylineLengthM } from './geo';
import { averageSpeedKmh } from './routing';
import { rideRoute } from './rides';

/**
 * Live-ride geometry. The driver's path is the published route preceded by a short
 * "approach" leg, so the driver can visibly arrive at the first pickup before boarding.
 */
export const APPROACH_DISTANCE_M = 700;
/** Within this many metres of the destination the ride counts as "arriving". */
export const ARRIVING_DISTANCE_M = 600;

export function buildLivePath(ride: { stops: readonly RideStop[] }): LatLng[] {
  const route = rideRoute(ride);
  const first = route[0]!;
  const second = route[1] ?? first;
  const behind = (bearingDegrees(first, second) + 180) % 360;
  return [destinationPoint(first, behind, APPROACH_DISTANCE_M), ...route];
}

export function livePositionAt(path: readonly LatLng[], progressM: number) {
  const { point, bearing } = pointAtDistance(path, progressM);
  return { lat: point.lat, lng: point.lng, heading: bearing };
}

export interface LiveSnapshot {
  lat: number;
  lng: number;
  heading: number;
  progressM: number;
  remainingM: number;
  etaMin: number;
}

/** Position plus ETA at the vehicle's nominal average speed. */
export function liveSnapshot(
  path: readonly LatLng[],
  progressM: number,
  vehicle: VehicleType,
  at: Date,
): LiveSnapshot {
  const total = polylineLengthM(path);
  const clamped = Math.max(0, Math.min(total, progressM));
  const metersPerMinute = (averageSpeedKmh(vehicle, at) * 1000) / 60;
  const remainingM = Math.max(0, total - clamped);
  return {
    ...livePositionAt(path, clamped),
    progressM: Math.round(clamped),
    remainingM: Math.round(remainingM),
    etaMin: Math.max(0, Math.round(remainingM / metersPerMinute)),
  };
}

/** Distance along the live path at which a given route point is reached. */
export function pathDistanceToRouteDistance(routeAlongM: number): number {
  return APPROACH_DISTANCE_M + routeAlongM;
}
