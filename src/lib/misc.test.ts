import { describe, expect, it } from 'vitest';
import { destinationPoint, haversineMeters, pointAtDistance, polylineLengthM, projectOnPolyline, createProjector, boundsOf } from './geo';
import { calculateRideImpact, summarizeImpact } from './impact';
import { describeRecurrence, expandRecurrence, NO_RECURRENCE } from './recurrence';
import { createRateLimiter } from './rateLimit';
import { maskEmail, maskPhone, sanitizeLine, sanitizePhone, sanitizeText } from './sanitize';
import { allowedTransitions, canTransition, tabForStatus } from './rides';
import { analyzePickup } from './pickup';
import { PICKUP_LANDMARKS, toPlaceRef } from '@/config/places';
import { NOW, place } from '@/test/fixtures';

describe('geo', () => {
  it('computes great-circle distance', () => {
    const d = haversineMeters({ lat: 17.5, lng: 78.3 }, { lat: 17.5, lng: 78.4 });
    expect(d).toBeGreaterThan(10_500);
    expect(d).toBeLessThan(10_700);
  });

  it('projects points onto a polyline and tracks distance along it', () => {
    const line = [place('nallagandla'), place('lingampally'), place('miyapur')];
    const onLine = projectOnPolyline(place('lingampally'), line);
    expect(onLine.distanceM).toBeLessThan(1);
    expect(onLine.alongM).toBeCloseTo(haversineMeters(line[0]!, line[1]!), -1);
    const total = polylineLengthM(line);
    expect(projectOnPolyline(place('miyapur'), line).alongM).toBeCloseTo(total, -1);
  });

  it('moves a point by distance and bearing', () => {
    const start = place('miyapur');
    const moved = destinationPoint(start, 90, 1000);
    expect(haversineMeters(start, moved)).toBeCloseTo(1000, -1);
    expect(moved.lng).toBeGreaterThan(start.lng);
  });

  it('samples a point along a polyline', () => {
    const line = [place('nallagandla'), place('campus')];
    const mid = pointAtDistance(line, polylineLengthM(line) / 2);
    expect(haversineMeters(mid.point, line[0]!)).toBeCloseTo(polylineLengthM(line) / 2, -2);
  });

  it('projects and unprojects consistently', () => {
    const points = [place('nallagandla'), place('campus')];
    const projector = createProjector(boundsOf(points), 800, 500, 60);
    const xy = projector.project(points[1]!);
    const back = projector.unproject(xy.x, xy.y);
    expect(haversineMeters(back, points[1]!)).toBeLessThan(2);
  });
});

describe('impact calculation', () => {
  it('is transparent: CO₂ = distance × factor × seats', () => {
    const impact = calculateRideImpact({
      departAt: NOW.toISOString(),
      distanceKm: 10,
      vehicleType: 'car',
      seatsShared: 2,
      role: 'passenger',
    });
    expect(impact.vehiclesAvoided).toBe(2);
    expect(impact.distanceSharedKm).toBe(20);
    expect(impact.co2AvoidedKg).toBeCloseTo(20 * 0.17, 5);
  });

  it('uses the lower bike factor and counts a driver’s carried passengers the same way', () => {
    const impact = calculateRideImpact({
      departAt: NOW.toISOString(),
      distanceKm: 12,
      vehicleType: 'bike',
      seatsShared: 1,
      role: 'driver',
    });
    expect(impact.co2AvoidedKg).toBeCloseTo(12 * 0.06, 5);
  });

  it('reports no money figures at all — rides are free', () => {
    const impact = calculateRideImpact({ departAt: NOW.toISOString(), distanceKm: 10, vehicleType: 'car', seatsShared: 1, role: 'passenger' });
    expect(Object.keys(impact).sort()).toEqual(['co2AvoidedKg', 'distanceSharedKm', 'vehiclesAvoided']);
    expect(summarizeImpact([], NOW)).not.toHaveProperty('moneySaved');
  });

  it('summarises records and buckets them by week', () => {
    const records = [0, 1, 8].map((daysAgo) => ({
      departAt: new Date(NOW.getTime() - daysAgo * 86_400_000).toISOString(),
      distanceKm: 10,
      vehicleType: 'car' as const,
      seatsShared: 1,
      role: 'passenger' as const,
    }));
    const summary = summarizeImpact(records, NOW, 4);
    expect(summary.sharedRides).toBe(3);
    expect(summary.vehiclesAvoided).toBe(3);
    expect(summary.weekly).toHaveLength(4);
    expect(summary.weekly.reduce((sum, point) => sum + point.value, 0)).toBe(3);
    expect(summary.co2AvoidedKg).toBeCloseTo(5.1, 1);
  });
});

describe('recurrence', () => {
  const monday = new Date('2026-10-05T08:10:00');

  it('produces a single ride when not recurring', () => {
    expect(expandRecurrence(monday, NO_RECURRENCE)).toHaveLength(1);
  });

  it('expands every weekday over the chosen weeks, skipping weekends', () => {
    const dates = expandRecurrence(monday, { kind: 'weekdays', days: [], weeks: 2 });
    expect(dates).toHaveLength(10);
    expect(dates.every((d) => d.getDay() >= 1 && d.getDay() <= 5)).toBe(true);
    expect(dates.every((d) => d.getHours() === 8 && d.getMinutes() === 10)).toBe(true);
  });

  it('expands selected weekdays', () => {
    const dates = expandRecurrence(monday, { kind: 'selected', days: [1, 3], weeks: 2 });
    expect(dates.map((d) => d.getDay())).toEqual([1, 3, 1, 3]);
  });

  it('expands weekly on the same weekday', () => {
    const dates = expandRecurrence(monday, { kind: 'weekly', days: [], weeks: 3 });
    expect(dates).toHaveLength(3);
    expect(dates.every((d) => d.getDay() === 1)).toBe(true);
  });

  it('never exceeds the occurrence cap and describes itself', () => {
    expect(expandRecurrence(monday, { kind: 'weekdays', days: [], weeks: 4 }, 12)).toHaveLength(12);
    expect(describeRecurrence({ kind: 'weekdays', days: [], weeks: 2 })).toBe('Every weekday for 2 weeks');
    expect(describeRecurrence({ kind: 'selected', days: [3, 1], weeks: 1 })).toBe('Mon, Wed for 1 week');
  });
});

describe('rate limiter', () => {
  it('allows up to max hits per window, then blocks with a retry hint', () => {
    const limiter = createRateLimiter();
    const rule = { max: 3, windowMs: 1000 };
    expect(limiter.check('k', rule, 0).ok).toBe(true);
    expect(limiter.check('k', rule, 100).ok).toBe(true);
    expect(limiter.check('k', rule, 200).ok).toBe(true);
    const blocked = limiter.check('k', rule, 300);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterMs).toBe(700);
    expect(limiter.check('k', rule, 1001).ok).toBe(true);
  });

  it('isolates keys and throws a rate_limited error via assert', () => {
    const limiter = createRateLimiter();
    const rule = { max: 1, windowMs: 1000 };
    limiter.assert('a', rule, 0);
    expect(() => limiter.assert('a', rule, 1)).toThrow(/too quickly/);
    expect(() => limiter.assert('b', rule, 1)).not.toThrow();
  });
});

describe('sanitisation', () => {
  it('strips markup, control and bidi characters and collapses whitespace', () => {
    expect(sanitizeText('<script>alert(1)</script>Hello‮  world\u0000')).toBe('alert(1)Hello world');
    expect(sanitizeLine('  Hello \n\t world  ')).toBe('Hello world');
  });

  it('keeps legitimate punctuation and non-latin text', () => {
    expect(sanitizeText("I'm at gate 2 & it's 5 < 6")).toBe("I'm at gate 2 & it's 5 < 6");
    expect(sanitizeLine('రాహుల్ నగర్')).toBe('రాహుల్ నగర్');
  });

  it('enforces maximum length', () => {
    expect(sanitizeText('x'.repeat(50), 10)).toHaveLength(10);
  });

  it('normalises and masks phone numbers and emails', () => {
    expect(sanitizePhone('98765 43210')).toBe('+919876543210');
    expect(sanitizePhone('+91 98765-43210')).toBe('+919876543210');
    expect(maskPhone('+919876543210')).toBe('+91 ••••• 3210');
    expect(maskEmail('ananya@example.com')).toMatch(/^an•+@example\.com$/);
  });
});

describe('ride lifecycle', () => {
  it('only allows forward transitions', () => {
    expect(canTransition('scheduled', 'driver_arriving')).toBe(true);
    expect(canTransition('scheduled', 'completed')).toBe(false);
    expect(canTransition('arriving', 'completed')).toBe(true);
    expect(allowedTransitions('completed')).toEqual([]);
    expect(allowedTransitions('cancelled')).toEqual([]);
  });

  it('maps statuses to history tabs', () => {
    expect(tabForStatus('scheduled')).toBe('upcoming');
    expect(tabForStatus('boarding')).toBe('active');
    expect(tabForStatus('in_progress')).toBe('active');
    expect(tabForStatus('completed')).toBe('completed');
    expect(tabForStatus('cancelled')).toBe('cancelled');
  });
});

describe('analyzePickup', () => {
  const route = [place('nallagandla'), place('lingampally'), place('miyapur'), place('campus')];
  const base = {
    route,
    routeStops: [place('lingampally'), place('miyapur')],
    landmarks: PICKUP_LANDMARKS.map(toPlaceRef),
    vehicle: 'car' as const,
    at: new Date('2026-10-05T08:00:00'),
  };

  it('needs no suggestion for a passenger standing on the route', () => {
    const result = analyzePickup({ ...base, passenger: place('lingampally') });
    expect(result.onRoute).toBe(true);
    expect(result.suggestion).toBeNull();
    expect(result.customDetourMin).toBe(0);
  });

  it('estimates a detour for an off-route passenger and finds a nearby point the driver already passes', () => {
    const passenger = { name: 'Custom', ...destinationPoint(place('lingampally'), 0, 500) };
    const result = analyzePickup({ ...base, passenger });
    expect(result.onRoute).toBe(false);
    expect(result.customDetourMin).toBeGreaterThan(0);
    expect(result.suggestion?.point.name).toBe('Lingampally Railway Station');
    expect(result.suggestion?.walkingMeters).toBeGreaterThan(400);
    expect(result.suggestion?.walkingMeters).toBeLessThan(800);
    expect(result.suggestion?.driverDetourMin).toBe(0);
  });

  it('offers nothing when every candidate is too far to walk', () => {
    const passenger = { name: 'Far away', ...destinationPoint(place('lingampally'), 0, 3000) };
    expect(analyzePickup({ ...base, passenger }).suggestion).toBeNull();
  });
});
