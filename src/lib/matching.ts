import { matchingConfig as cfg } from '@/config/rules';
import type { LatLng, PlaceRef, RideListing } from '@/types/domain';
import type {
  ExclusionReason,
  MatchBreakdown,
  MatchContext,
  PickupAnalysis,
  RideMatch,
  RideSearchQuery,
  SearchDiagnostics,
  SearchPreferences,
  SearchResult,
} from '@/types/matching';
import { haversineMeters, projectOnPolyline, polylineLengthM, sampleSegment } from './geo';
import { analyzePickup, type DistanceEstimator } from './pickup';
import { etaAtDistance, rideRoute } from './rides';
import { parseLocalDateTime, timeCompatibility } from './time';

/* ---------------------------------------------------------------- helpers */

/** 100 at or below `full`, 0 at or above `zero`, linear in between. */
export function decay(value: number, full: number, zero: number): number {
  if (value <= full) return 100;
  if (value >= zero) return 0;
  return 100 * (1 - (value - full) / (zero - full));
}

const round = (value: number) => Math.round(value);

/* ------------------------------------------------------- component scores */

export interface RouteSimilarity {
  /** 0–100. */
  score: number;
  forward: boolean;
  pickupAlongM: number;
  dropoffAlongM: number;
  pickupDistanceM: number;
  dropoffDistanceM: number;
}

/**
 * How closely the driver's path follows the passenger's intended journey. The passenger's
 * straight-line trip is sampled and each sample is scored by its distance from the driver's
 * path. Travelling the wrong way along the path is heavily penalised.
 */
export function routeSimilarity(from: LatLng, to: LatLng, route: readonly LatLng[]): RouteSimilarity {
  const pickup = projectOnPolyline(from, route);
  const dropoff = projectOnPolyline(to, route);
  const samples = sampleSegment(from, to, cfg.route.samples);
  const coverage =
    samples.reduce((sum, sample) => sum + decay(projectOnPolyline(sample, route).distanceM, cfg.route.fullM, cfg.route.zeroM), 0) /
    samples.length;
  const forward = dropoff.alongM - pickup.alongM >= cfg.route.minForwardM;
  return {
    score: forward ? coverage : coverage * cfg.route.oppositePenalty,
    forward,
    pickupAlongM: pickup.alongM,
    dropoffAlongM: dropoff.alongM,
    pickupDistanceM: pickup.distanceM,
    dropoffDistanceM: dropoff.distanceM,
  };
}

export function pickupProximityScore(distanceM: number): number {
  return decay(distanceM, cfg.pickup.fullM, cfg.pickup.zeroM);
}

const MUSIC_LEVEL = { quiet: 0, soft: 1, lively: 2 } as const;

export interface PreferenceCompatibility {
  score: number;
  /** Explicit "must have" choices (smoking, vehicle, women-only) that the ride violates. */
  hardMismatch: boolean;
}

export function preferenceCompatibility(
  wanted: SearchPreferences,
  ride: Pick<RideListing, 'preferences' | 'vehicleType'>,
): PreferenceCompatibility {
  const smokingOk = wanted.smoking === 'any' || ride.preferences.smoking === 'not_allowed';
  const vehicleOk = wanted.vehicle === 'any' || wanted.vehicle === ride.vehicleType;
  const womenOk = !wanted.womenOnly || ride.preferences.genderPolicy === 'women_only';

  let musicFit = 1;
  if (wanted.music !== 'any') {
    const gap = MUSIC_LEVEL[ride.preferences.music] - MUSIC_LEVEL[wanted.music];
    musicFit = gap <= 0 ? 1 : gap === 1 ? 0.5 : 0;
  }

  const items: Array<{ weight: number; fit: number }> = [
    { weight: 3, fit: smokingOk ? 1 : 0 },
    { weight: 2, fit: musicFit },
    { weight: 2, fit: vehicleOk ? 1 : 0 },
    { weight: 3, fit: womenOk ? 1 : 0 },
  ];
  const totalWeight = items.reduce((sum, item) => sum + item.weight, 0);
  const score = (items.reduce((sum, item) => sum + item.weight * item.fit, 0) / totalWeight) * 100;
  return { score, hardMismatch: !smokingOk || !vehicleOk || !womenOk };
}

export function weightedScore(breakdown: MatchBreakdown): number {
  const w = cfg.weights;
  return round(
    breakdown.route * w.route +
      breakdown.pickup * w.pickup +
      breakdown.time * w.time +
      breakdown.preferences * w.preferences,
  );
}

/* ----------------------------------------------------------- explanations */

function placeLabel(place: PlaceRef, campus?: PlaceRef): string {
  if (campus && haversineMeters(place, campus) < 700) return 'campus';
  return place.name;
}

function formatMeters(meters: number): string {
  if (meters >= 1000) return `${(meters / 1000).toFixed(1)} km`;
  return `${Math.max(50, Math.round(meters / 50) * 50)} m`;
}

function minutesText(minutes: number): string {
  return `${minutes} minute${minutes === 1 ? '' : 's'}`;
}

interface ExplainInput {
  query: RideSearchQuery;
  ride: RideListing;
  score: number;
  breakdown: MatchBreakdown;
  pickupDistanceM: number;
  timeDeltaMin: number;
  campus?: PlaceRef;
}

export function explainMatch(input: ExplainInput): { headline: string; reasons: string[] } {
  const { query, ride, breakdown, pickupDistanceM, timeDeltaMin, campus } = input;
  const destination = placeLabel(query.to, campus);

  const pickupClause =
    pickupDistanceM <= 100
      ? 'stops right at your pickup point'
      : `passes within ${formatMeters(pickupDistanceM)} of your pickup point`;

  let timeClause: string;
  let timeReason: string;
  if (query.timeMode === 'arrive') {
    if (timeDeltaMin <= 0) {
      timeClause = `reaches ${destination} right on your requested arrival time`;
      timeReason = `Reaches ${destination} right on your requested arrival time.`;
    } else {
      timeClause = `reaches ${destination} ${minutesText(timeDeltaMin)} before your requested arrival time`;
      timeReason = `Reaches ${destination} ${minutesText(timeDeltaMin)} before your requested arrival time.`;
    }
  } else if (Math.abs(timeDeltaMin) <= 2) {
    timeClause = 'leaves right when you want to leave';
    timeReason = 'Leaves right when you want to leave.';
  } else if (timeDeltaMin > 0) {
    timeClause = `leaves ${minutesText(timeDeltaMin)} after your requested time`;
    timeReason = `Leaves ${minutesText(timeDeltaMin)} after your requested time.`;
  } else {
    timeClause = `leaves ${minutesText(-timeDeltaMin)} before your requested time`;
    timeReason = `Leaves ${minutesText(-timeDeltaMin)} before your requested time.`;
  }

  const lead = input.score >= 75 ? 'Recommended because' : input.score >= 55 ? 'A reasonable fit because' : 'Partial match because';
  const headline = `${lead} the driver ${pickupClause} and ${timeClause}.`;

  const reasons: string[] = [
    `The driver ${pickupClause}.`,
    timeReason,
    `Follows ${round(breakdown.route)}% of your intended route.`,
  ];

  const { ratingAvg, ratingCount } = ride.driver;
  if (ratingCount === 0) reasons.push('New driver — verified campus member.');
  else if (ratingAvg >= 4.5 && ratingCount >= 5) reasons.push(`Driver rated ${ratingAvg.toFixed(1)} by ${ratingCount} riders.`);

  return { headline, reasons };
}

/* ------------------------------------------------------------- the engine */

interface Evaluation {
  match?: RideMatch;
  excluded?: ExclusionReason;
}

export function evaluateRide(
  query: RideSearchQuery,
  ride: RideListing,
  ctx: MatchContext,
  estimator?: DistanceEstimator,
): Evaluation {
  const requestedAt = parseLocalDateTime(query.date, query.time);
  const route = rideRoute(ride);

  if (ride.status !== 'scheduled' || new Date(ride.departAt).getTime() < ctx.now.getTime()) {
    return { excluded: 'status' };
  }
  if (Math.abs(new Date(ride.departAt).getTime() - requestedAt.getTime()) > 12 * 3_600_000) {
    return { excluded: 'date' };
  }
  if (ride.seatsAvailable < Math.max(query.passengers, query.minSeats)) return { excluded: 'seats' };
  if (ride.preferences.genderPolicy === 'women_only' && ctx.passengerGender !== 'female') {
    return { excluded: 'gender' };
  }
  if (query.minRating > 0 && ride.driver.ratingCount > 0 && ride.driver.ratingAvg < query.minRating) {
    return { excluded: 'rating' };
  }

  const similarity = routeSimilarity(query.from, query.to, route);
  if (!similarity.forward) return { excluded: 'direction' };
  if (similarity.pickupDistanceM > cfg.pickup.maxWalkM) return { excluded: 'pickup' };
  if (similarity.dropoffDistanceM > cfg.maxDropoffOffRouteM) return { excluded: 'route' };

  const pickupAt = etaAtDistance(ride, similarity.pickupAlongM);
  const arrivalAt = etaAtDistance(ride, similarity.dropoffAlongM);
  const time = timeCompatibility({
    requested: requestedAt,
    actual: query.timeMode === 'depart' ? pickupAt : arrivalAt,
    mode: query.timeMode,
    windowMin: query.departureWindowMin,
  });
  if (!time.withinWindow) return { excluded: 'time' };

  const preferences = preferenceCompatibility(query.preferences, ride);
  if (preferences.hardMismatch) return { excluded: 'preferences' };

  const breakdown: MatchBreakdown = {
    route: round(similarity.score),
    pickup: round(pickupProximityScore(similarity.pickupDistanceM)),
    time: time.score,
    preferences: round(preferences.score),
  };
  const score = weightedScore(breakdown);
  if (score < cfg.minScore) return { excluded: 'low_match' };

  const pickup: PickupAnalysis = analyzePickup({
    passenger: query.from,
    route,
    routeStops: ride.stops.slice(1, -1),
    landmarks: ctx.pickupCandidates,
    vehicle: ride.vehicleType,
    at: pickupAt,
    estimator,
  });

  const { headline, reasons } = explainMatch({
    query,
    ride,
    score,
    breakdown,
    pickupDistanceM: similarity.pickupDistanceM,
    timeDeltaMin: time.deltaMin,
    campus: ctx.campus,
  });

  return {
    match: {
      ride,
      score,
      breakdown,
      pickupDistanceM: Math.round(similarity.pickupDistanceM),
      dropoffDistanceM: Math.round(similarity.dropoffDistanceM),
      estimatedPickupAt: pickupAt.toISOString(),
      estimatedArrivalAt: arrivalAt.toISOString(),
      timeDeltaMin: time.deltaMin,
      headline,
      reasons,
      pickup,
    },
  };
}

export function buildSuggestions(
  excludedBy: SearchDiagnostics['excludedBy'],
  considered: number,
  query: RideSearchQuery,
): string[] {
  const suggestions: string[] = [];
  const count = (reason: ExclusionReason) => excludedBy[reason] ?? 0;

  if (considered === 0 || count('date') + count('status') >= considered) {
    suggestions.push('No rides are posted for that day yet — try another date, or offer this route yourself.');
  }
  if (count('time') > 0) {
    suggestions.push(
      query.departureWindowMin < 120
        ? 'Try expanding your departure window.'
        : 'Try a different time of day — rides on this route leave at other times.',
    );
  }
  if (count('seats') > 0) suggestions.push('Try fewer passengers or a smaller minimum-seats filter.');
  if (count('pickup') + count('route') > 0) {
    suggestions.push('Try a nearby metro station or main junction as your pickup point.');
  }
  if (count('direction') > 0) suggestions.push('Some rides run the opposite way — check that From and To are not swapped.');
  if (count('rating') > 0) suggestions.push('Try lowering the minimum driver rating.');
  if (count('preferences') + count('gender') > 0) suggestions.push('Try relaxing your preference filters.');
  if (suggestions.length === 0) suggestions.push('Try expanding your departure window or choosing a different pickup point.');
  return suggestions.slice(0, 4);
}

export function matchRides(
  query: RideSearchQuery,
  rides: readonly RideListing[],
  ctx: MatchContext,
  estimator?: DistanceEstimator,
): SearchResult {
  const excludedBy: SearchDiagnostics['excludedBy'] = {};
  const matches: RideMatch[] = [];
  for (const ride of rides) {
    const result = evaluateRide(query, ride, ctx, estimator);
    if (result.match) matches.push(result.match);
    else if (result.excluded) excludedBy[result.excluded] = (excludedBy[result.excluded] ?? 0) + 1;
  }
  matches.sort(
    (a, b) => b.score - a.score || new Date(a.ride.departAt).getTime() - new Date(b.ride.departAt).getTime(),
  );
  return {
    matches,
    diagnostics: {
      considered: rides.length,
      excludedBy,
      suggestions: matches.length === 0 ? buildSuggestions(excludedBy, rides.length, query) : [],
    },
  };
}

/** Total route length in metres — exposed for UI summaries. */
export function rideLengthMeters(ride: RideListing): number {
  return polylineLengthM(rideRoute(ride));
}
