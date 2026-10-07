import { describe, expect, it } from 'vitest';
import { matchingConfig } from '@/config/rules';
import { destinationPoint } from './geo';
import {
  decay,
  evaluateRide,
  matchRides,
  preferenceCompatibility,
  routeSimilarity,
  weightedScore,
} from './matching';
import { rideRoute } from './rides';
import { addMinutes, toLocalTimeString } from './time';
import { makeContext, makeQuery, makeRide, place } from '@/test/fixtures';

describe('matching weights', () => {
  it('sum to exactly 100%', () => {
    const sum = Object.values(matchingConfig.weights).reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(1, 10);
  });

  it('combine a breakdown using the documented 40/25/20/15 split', () => {
    expect(weightedScore({ route: 100, pickup: 100, time: 100, preferences: 100 })).toBe(100);
    expect(weightedScore({ route: 100, pickup: 0, time: 0, preferences: 0 })).toBe(40);
    expect(weightedScore({ route: 0, pickup: 100, time: 0, preferences: 0 })).toBe(25);
    expect(weightedScore({ route: 0, pickup: 0, time: 100, preferences: 0 })).toBe(20);
    expect(weightedScore({ route: 0, pickup: 0, time: 0, preferences: 100 })).toBe(15);
  });

  it('has no price factor: SmartRide is free, so cost never influences a match', () => {
    expect(Object.keys(matchingConfig.weights).sort()).toEqual(['pickup', 'preferences', 'route', 'time']);
  });
});

describe('decay', () => {
  it('is 100 inside the full radius, 0 beyond the zero radius, linear between', () => {
    expect(decay(50, 100, 300)).toBe(100);
    expect(decay(400, 100, 300)).toBe(0);
    expect(decay(200, 100, 300)).toBe(50);
  });
});

describe('route similarity', () => {
  const ride = makeRide();
  const route = rideRoute(ride);

  it('scores a trip that follows the driver path close to 100', () => {
    const result = routeSimilarity(place('nallagandla'), place('campus'), route);
    expect(result.forward).toBe(true);
    expect(result.score).toBeGreaterThan(90);
  });

  it('scores a sub-trip along the path highly (Lingampally → campus)', () => {
    const result = routeSimilarity(place('lingampally'), place('campus'), route);
    expect(result.forward).toBe(true);
    expect(result.score).toBeGreaterThan(85);
    expect(result.pickupDistanceM).toBeLessThan(50);
  });

  it('penalises travelling against the driver direction', () => {
    const result = routeSimilarity(place('campus'), place('nallagandla'), route);
    expect(result.forward).toBe(false);
    expect(result.score).toBeLessThan(20);
  });

  it('scores an unrelated corridor low', () => {
    const result = routeSimilarity(place('financial-district'), place('madhapur'), route);
    expect(result.score).toBeLessThan(35);
  });
});

describe('preference compatibility', () => {
  const ride = makeRide();

  it('is perfect when the passenger has no constraints', () => {
    const result = preferenceCompatibility({ smoking: 'any', music: 'any', vehicle: 'any', womenOnly: false }, ride);
    expect(result.score).toBe(100);
    expect(result.hardMismatch).toBe(false);
  });

  it('flags hard mismatches for smoking', () => {
    const smokingRide = makeRide({ preferences: { smoking: 'allowed' } });
    const result = preferenceCompatibility({ smoking: 'not_allowed', music: 'any', vehicle: 'any', womenOnly: false }, smokingRide);
    expect(result.hardMismatch).toBe(true);
  });

  it('treats loud music as a soft penalty, not a hard exclusion', () => {
    const lively = makeRide({ preferences: { music: 'lively' } });
    const result = preferenceCompatibility({ smoking: 'any', music: 'quiet', vehicle: 'any', womenOnly: false }, lively);
    expect(result.hardMismatch).toBe(false);
    expect(result.score).toBeLessThan(100);
  });
});

describe('matchRides', () => {
  const ride = makeRide();
  const arrival = new Date(ride.arriveAt);
  const ctx = makeContext();
  const baseQuery = makeQuery({ time: toLocalTimeString(addMinutes(arrival, 15)) });

  it('returns a strong match with a full breakdown for an on-route trip', () => {
    const { matches } = matchRides(baseQuery, [ride], ctx);
    expect(matches).toHaveLength(1);
    const match = matches[0]!;
    expect(match.score).toBeGreaterThanOrEqual(85);
    expect(match.breakdown.route).toBeGreaterThan(90);
    expect(match.breakdown.pickup).toBe(100);
    expect(match.breakdown.time).toBe(100);
    expect(match.breakdown.preferences).toBe(100);
    expect(match.timeDeltaMin).toBe(15);
  });

  it('explains why the ride is recommended in plain language', () => {
    const match = matchRides(baseQuery, [ride], ctx).matches[0]!;
    expect(match.headline).toMatch(/^Recommended because the driver/);
    expect(match.headline).toContain('reaches campus 15 minutes before your requested arrival time');
    expect(match.reasons.length).toBeGreaterThanOrEqual(3);
  });

  it('describes pickup distance when the route passes near but not at the pickup', () => {
    const near = destinationPoint(place('chandanagar'), 0, 600);
    const query = { ...baseQuery, from: { name: 'Near Chandanagar', ...near } };
    const match = matchRides(query, [ride], ctx).matches[0]!;
    expect(match.headline).toMatch(/passes within (5|6|7)\d\d m of your pickup point/);
  });

  it('does not simply return every ride — wrong direction, seats and gender are excluded', () => {
    const opposite = makeRide({ id: 'opp', origin: 'campus', via: ['miyapur'], destination: 'nallagandla' });
    const full = makeRide({ id: 'full', seatsTotal: 2, seatsTaken: 2 });
    const womenOnly = makeRide({ id: 'women', preferences: { genderPolicy: 'women_only' } });
    const result = matchRides(baseQuery, [ride, opposite, full, womenOnly], makeContext({ passengerGender: 'male' }));
    expect(result.matches.map((m) => m.ride.id)).toEqual(['ride-1']);
    expect(result.diagnostics.excludedBy.direction).toBe(1);
    expect(result.diagnostics.excludedBy.seats).toBe(1);
    expect(result.diagnostics.excludedBy.gender).toBe(1);
  });

  it('excludes rides that would arrive after the requested deadline', () => {
    const query = { ...baseQuery, time: toLocalTimeString(addMinutes(arrival, -20)) };
    const result = matchRides(query, [ride], ctx);
    expect(result.matches).toHaveLength(0);
    expect(result.diagnostics.excludedBy.time).toBe(1);
  });

  it('suggests expanding the departure window when only timing is the problem', () => {
    const query = { ...baseQuery, timeMode: 'depart' as const, time: '10:30' };
    const result = matchRides(query, [ride], ctx);
    expect(result.matches).toHaveLength(0);
    expect(result.diagnostics.suggestions).toContain('Try expanding your departure window.');
  });

  it('suggests another date when rides exist only on a different day', () => {
    const tomorrowRide = makeRide({ id: 'later', departAt: new Date('2026-10-07T08:10:00') });
    const result = matchRides(baseQuery, [tomorrowRide], ctx);
    expect(result.diagnostics.excludedBy.date).toBe(1);
    expect(result.diagnostics.suggestions[0]).toMatch(/another date/i);
  });

  it('ranks the better-fitting ride first', () => {
    const worseTime = makeRide({ id: 'earlier', departAt: new Date('2026-10-05T07:10:00') });
    const result = matchRides({ ...baseQuery, departureWindowMin: 120 }, [worseTime, ride], ctx);
    expect(result.matches.length).toBe(2);
    expect(result.matches[0]!.ride.id).toBe('ride-1');
    expect(result.matches[0]!.score).toBeGreaterThan(result.matches[1]!.score);
  });

  it('never matches rides that already left or are not scheduled', () => {
    const departed = makeRide({ id: 'gone', departAt: new Date('2026-10-05T05:00:00') });
    const active = makeRide({ id: 'active', status: 'in_progress' });
    const result = matchRides(baseQuery, [departed, active], ctx);
    expect(result.matches).toHaveLength(0);
    expect(result.diagnostics.excludedBy.status).toBe(2);
  });

  it('recommends a pickup point when the passenger is away from the route', () => {
    const offRoute = destinationPoint(place('miyapur'), 180, 600);
    const query = { ...baseQuery, from: { name: 'Custom pin', ...offRoute } };
    const match = evaluateRide(query, ride, ctx).match!;
    expect(match.pickup.onRoute).toBe(false);
    expect(match.pickup.suggestion).not.toBeNull();
    expect(match.pickup.suggestion!.point.name).toBe('Miyapur Metro Station');
    expect(match.pickup.suggestion!.walkingMeters).toBeGreaterThan(400);
    expect(match.pickup.suggestion!.driverDetourMin).toBeLessThan(match.pickup.customDetourMin);
  });

  it('does not recommend a pickup when the passenger is already on the route', () => {
    const match = evaluateRide(baseQuery, ride, ctx).match!;
    expect(match.pickup.onRoute).toBe(true);
    expect(match.pickup.suggestion).toBeNull();
  });
});
