import { matchingConfig } from '@/config/rules';
import type { LatLng, PlaceRef, VehicleType } from '@/types/domain';
import type { PickupAnalysis, PickupSuggestion } from '@/types/matching';
import { haversineMeters, polylineLengthM, projectOnPolyline } from './geo';
import { averageSpeedKmh, estimateWalkingMinutes } from './routing';

/**
 * Abstraction over "how far is it to walk / how long does the detour take". The offline
 * implementation uses straight-line estimates; when a maps provider is connected, build an
 * estimator from real walking/driving routes and pass it in — the algorithm is unchanged.
 */
export interface DistanceEstimator {
  walkMeters(from: LatLng, to: LatLng): number;
  detourMinutes(offRouteMeters: number, vehicle: VehicleType, at: Date): number;
}

const WALKING_CIRCUITY = 1.2;
const DRIVING_CIRCUITY = 1.3;
/** Landmarks further than this from the route are not worth asking a driver to visit. */
const MAX_CANDIDATE_OFF_ROUTE_M = 400;
const MAX_WALK_M = 1500;

export const offlineEstimator: DistanceEstimator = {
  walkMeters: (from, to) => haversineMeters(from, to) * WALKING_CIRCUITY,
  detourMinutes(offRouteMeters, vehicle, at) {
    if (offRouteMeters <= 100) return 0;
    const metersPerMinute = (averageSpeedKmh(vehicle, at) * 1000) / 60;
    // Out and back to the point, along roads rather than as the crow flies.
    return Math.max(1, Math.round((2 * offRouteMeters * DRIVING_CIRCUITY) / metersPerMinute));
  },
};

interface AnalyzeParams {
  passenger: PlaceRef;
  route: readonly LatLng[];
  /** Named points the driver already stops at (intermediate stops). */
  routeStops: readonly PlaceRef[];
  /** Known landmarks (metro stations, junctions …) that could serve as a pickup point. */
  landmarks: readonly PlaceRef[];
  vehicle: VehicleType;
  at: Date;
  estimator?: DistanceEstimator;
}

function roundTo10(value: number): number {
  return Math.round(value / 10) * 10;
}

export function analyzePickup(params: AnalyzeParams): PickupAnalysis {
  const { passenger, route, vehicle, at, estimator = offlineEstimator } = params;
  const projection = projectOnPolyline(passenger, route);
  const offRouteMeters = projection.distanceM;
  const onRoute = offRouteMeters <= matchingConfig.onRouteM;
  const customDetourMin = estimator.detourMinutes(offRouteMeters, vehicle, at);

  if (onRoute) return { offRouteMeters, onRoute, customDetourMin, suggestion: null };

  const total = polylineLengthM(route) || 1;
  const seen: LatLng[] = [];
  let best: { suggestion: PickupSuggestion; cost: number } | null = null;

  // The final destination is never a pickup, and nothing within the last 8% of the route is useful.
  const candidates = [...params.routeStops, ...params.landmarks];
  for (const candidate of candidates) {
    if (seen.some((point) => haversineMeters(point, candidate) < 60)) continue;
    seen.push(candidate);

    const onPath = projectOnPolyline(candidate, route);
    if (onPath.distanceM > MAX_CANDIDATE_OFF_ROUTE_M) continue;
    if (onPath.alongM > total * 0.92) continue;

    const walkingMeters = estimator.walkMeters(passenger, candidate);
    if (walkingMeters > MAX_WALK_M) continue;

    const driverDetourMin = estimator.detourMinutes(onPath.distanceM, vehicle, at);
    const walkingMinutes = estimateWalkingMinutes(walkingMeters);
    // Weigh the driver's time double: the passenger is the one asking for a favour.
    const cost = walkingMinutes + driverDetourMin * 2;
    if (best === null || cost < best.cost) {
      const savedMinutes = customDetourMin - driverDetourMin;
      best = {
        cost,
        suggestion: {
          point: { id: candidate.id, name: candidate.name, lat: candidate.lat, lng: candidate.lng },
          kind: params.routeStops.includes(candidate) ? 'stop' : 'landmark',
          walkingMeters: roundTo10(walkingMeters),
          walkingMinutes,
          driverDetourMin,
          reason:
            savedMinutes > 0
              ? `Saves the driver a ${savedMinutes} min detour for a ${walkingMinutes} min walk.`
              : `A ${walkingMinutes} min walk to a point the driver already passes.`,
        },
      };
    }
  }

  // Only recommend when it is genuinely better for the driver than picking the passenger up directly.
  if (best && best.suggestion.driverDetourMin < customDetourMin) {
    return { offRouteMeters, onRoute, customDetourMin, suggestion: best.suggestion };
  }
  return { offRouteMeters, onRoute, customDetourMin, suggestion: null };
}
