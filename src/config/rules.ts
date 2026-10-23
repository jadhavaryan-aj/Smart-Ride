import type { VehicleType } from '@/types/domain';

/**
 * Tunable business rules. Kept as plain data so they are easy to review, test and
 * (later) serve from a backend configuration table.
 */

export const matchingConfig = {
  /** Weights must sum to 1. */
  weights: { route: 0.4, pickup: 0.25, time: 0.2, preferences: 0.15 },
  /** Route similarity: full marks within `fullM` of the driver's path, zero beyond `zeroM`. */
  route: { fullM: 500, zeroM: 5000, samples: 12, minForwardM: 150, oppositePenalty: 0.15 },
  /** Pickup proximity: full marks within `fullM`, zero beyond `zeroM`. */
  pickup: { fullM: 150, zeroM: 3000, maxWalkM: 3500 },
  /** Scores below this are not shown as "smart matches". */
  minScore: 35,
  /** Passenger drop-off further than this from the driver's path is a route mismatch. */
  maxDropoffOffRouteM: 5000,
  /** Pickup within this distance of the path counts as "on route". */
  onRouteM: 250,
} as const;

export const timeConfig = {
  defaultWindowMin: 30,
  /** Depart mode: a ride leaving 0–`idealLateMin` minutes after the request is a perfect fit. */
  idealLateMin: 10,
  /** Arrive mode: arriving between `idealEarlyMin` and `idealEarlyMax` minutes early is perfect. */
  idealEarlyMin: 5,
  idealEarlyMax: 25,
  /** Arriving later than the deadline by more than this is excluded. */
  lateToleranceMin: 2,
} as const;

export const impactConfig = {
  /** kg CO2 per km for the vehicle a passenger did not have to take. Indicative real-world averages. */
  emissionFactorKgPerKm: { car: 0.17, bike: 0.06 } satisfies Record<VehicleType, number>,
  methodology:
    "Each seat filled replaces one solo trip of the same distance. CO₂ avoided = distance × a per-km emission factor for that vehicle type. These are indicative estimates, not measurements.",
} as const;

export const trafficConfig = {
  /** Average door-to-door speeds (km/h) used by the offline routing estimator. */
  speedKmh: {
    car: { peak: 24, offPeak: 32 },
    bike: { peak: 28, offPeak: 36 },
  },
  peakHours: [
    [7, 11],
    [16, 20],
  ] as ReadonlyArray<readonly [number, number]>,
  /** Road distance is roughly straight-line distance times this circuity factor in dense urban areas. */
  circuity: 1.32,
  walkingMetersPerMinute: 80,
} as const;

export const rideRules = {
  maxSeatsCar: 6,
  maxSeatsBike: 1,
  minLeadMinutes: 10,
  maxAdvanceDays: 60,
  maxStops: 4,
  maxRecurrenceOccurrences: 20,
  minRouteMeters: 800,
  notesMaxLength: 240,
  messageMaxLength: 500,
  reviewMaxLength: 280,
} as const;

export const rateLimits = {
  login: { max: 6, windowMs: 60_000 },
  signUp: { max: 5, windowMs: 60_000 },
  message: { max: 20, windowMs: 60_000 },
  request: { max: 8, windowMs: 60_000 },
  report: { max: 5, windowMs: 3_600_000 },
  search: { max: 40, windowMs: 60_000 },
  /** ID-review submissions and document re-uploads (the database enforces 5 per member and 20 per network per hour). */
  application: { max: 5, windowMs: 3_600_000 },
  /** Status lookups on the public Track page (the database also limits each Application ID and each network address). */
  track: { max: 8, windowMs: 60_000 },
} as const;
