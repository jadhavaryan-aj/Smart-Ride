import type {
  AccountStatus,
  AdminAnalytics,
  DensityCell,
  RideStatus,
  TimeSeriesPoint,
  VehicleType,
  VerificationStatus,
} from '@/types/domain';
import { ACTIVE_RIDE_STATUSES } from '@/types/domain';
import { calculateRideImpact } from './impact';
import { addDays, formatShortDate, startOfLocalDay, toLocalDateString } from './time';

/**
 * Pure analytics over neutral row shapes, shared by the demo backend and the Supabase
 * adapter (which feeds it rows fetched under the admin's RLS policies). Swapping this for
 * SQL views / materialised views is a drop-in change once data volume demands it.
 */

export interface AnalyticsRide {
  status: RideStatus;
  departAt: string;
  originName: string;
  destinationName: string;
  originLat: number;
  originLng: number;
  distanceKm: number;
  vehicleType: VehicleType;
  /** Seats actually filled on the ride. */
  seatsShared: number;
}

export interface AnalyticsProfile {
  createdAt: string;
  verificationStatus: VerificationStatus;
  accountStatus: AccountStatus;
  ratingAvg: number;
  ratingCount: number;
}

export interface AnalyticsInput {
  now: Date;
  profiles: readonly AnalyticsProfile[];
  rides: readonly AnalyticsRide[];
  openReports: number;
  pendingVerifications: number;
}

/** Cells with fewer rides than this are suppressed so no individual's origin can be inferred. */
export const DENSITY_MIN_RIDES = 3;
/** ≈ 1.1 km grid. */
export const DENSITY_CELL_DEGREES = 0.01;

function hourLabel(hour: number): string {
  const suffix = hour >= 12 ? 'PM' : 'AM';
  return `${hour % 12 === 0 ? 12 : hour % 12} ${suffix}`;
}

function shortPlace(name: string): string {
  return name.replace(/ (Metro|Railway) Station| X Roads/g, '');
}

export function computeAnalytics(input: AnalyticsInput): AdminAnalytics {
  const { now, profiles, rides } = input;
  const live = rides.filter((ride) => ride.status !== 'cancelled');
  const completed = rides.filter((ride) => ride.status === 'completed');
  const cancelled = rides.filter((ride) => ride.status === 'cancelled');

  let co2 = 0;
  let tripsAvoided = 0;
  for (const ride of completed) {
    const impact = calculateRideImpact({
      departAt: ride.departAt,
      distanceKm: ride.distanceKm,
      vehicleType: ride.vehicleType,
      seatsShared: ride.seatsShared,
      role: 'passenger',
    });
    co2 += impact.co2AvoidedKg;
    tripsAvoided += impact.vehiclesAvoided;
  }

  const ratingCount = profiles.reduce((sum, profile) => sum + profile.ratingCount, 0);
  const averageRating = ratingCount
    ? profiles.reduce((sum, profile) => sum + profile.ratingAvg * profile.ratingCount, 0) / ratingCount
    : 0;

  // Rides over time — last 30 days.
  const today = startOfLocalDay(now);
  const dayBuckets = new Map<string, { total: number; completed: number; label: string }>();
  for (let offset = 29; offset >= 0; offset -= 1) {
    const day = addDays(today, -offset);
    dayBuckets.set(toLocalDateString(day), { total: 0, completed: 0, label: formatShortDate(day) });
  }
  for (const ride of live) {
    const bucket = dayBuckets.get(toLocalDateString(new Date(ride.departAt)));
    if (!bucket) continue;
    bucket.total += 1;
    if (ride.status === 'completed') bucket.completed += 1;
  }
  const ridesOverTime: TimeSeriesPoint[] = [...dayBuckets.values()].map((bucket) => ({
    label: bucket.label,
    value: bucket.total,
    secondary: bucket.completed,
  }));

  // Popular routes.
  const routeCounts = new Map<string, number>();
  for (const ride of live) {
    const key = `${shortPlace(ride.originName)} → ${shortPlace(ride.destinationName)}`;
    routeCounts.set(key, (routeCounts.get(key) ?? 0) + 1);
  }
  const popularRoutes: TimeSeriesPoint[] = [...routeCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 7)
    .map(([label, value]) => ({ label, value }));

  // Peak departure hours.
  const hourly = new Map<number, number>();
  for (let hour = 6; hour <= 20; hour += 1) hourly.set(hour, 0);
  for (const ride of live) {
    const hour = new Date(ride.departAt).getHours();
    if (hourly.has(hour)) hourly.set(hour, (hourly.get(hour) ?? 0) + 1);
  }
  const peakDepartureTimes: TimeSeriesPoint[] = [...hourly.entries()].map(([hour, value]) => ({
    label: hourLabel(hour),
    value,
  }));

  // User growth — cumulative, last 12 weeks.
  const userGrowth: TimeSeriesPoint[] = [];
  for (let week = 11; week >= 0; week -= 1) {
    const end = addDays(today, -week * 7 + 1).getTime();
    userGrowth.push({
      label: formatShortDate(addDays(today, -week * 7)),
      value: profiles.filter((profile) => new Date(profile.createdAt).getTime() < end).length,
    });
  }

  // Anonymised density: ride origins on a coarse grid, small cells suppressed.
  const cutoff = addDays(today, -60).getTime();
  const cells = new Map<string, DensityCell>();
  for (const ride of live) {
    if (new Date(ride.departAt).getTime() < cutoff) continue;
    const lat = Math.round(ride.originLat / DENSITY_CELL_DEGREES) * DENSITY_CELL_DEGREES;
    const lng = Math.round(ride.originLng / DENSITY_CELL_DEGREES) * DENSITY_CELL_DEGREES;
    const key = `${lat.toFixed(3)}:${lng.toFixed(3)}`;
    const cell = cells.get(key) ?? { lat: Number(lat.toFixed(3)), lng: Number(lng.toFixed(3)), count: 0 };
    cell.count += 1;
    cells.set(key, cell);
  }
  const density = [...cells.values()].filter((cell) => cell.count >= DENSITY_MIN_RIDES);

  const finished = completed.length + cancelled.length;

  return {
    metrics: {
      verifiedUsers: profiles.filter((p) => p.verificationStatus === 'verified').length,
      totalUsers: profiles.length,
      activeRides: rides.filter((r) => ACTIVE_RIDE_STATUSES.includes(r.status)).length,
      scheduledRides: rides.filter((r) => r.status === 'scheduled').length,
      completedRides: completed.length,
      cancelledRides: cancelled.length,
      averageRating: Math.round(averageRating * 100) / 100,
      vehicleTripsAvoided: tripsAvoided,
      co2AvoidedKg: Math.round(co2 * 10) / 10,
      openReports: input.openReports,
      pendingVerifications: input.pendingVerifications,
    },
    ridesOverTime,
    popularRoutes,
    peakDepartureTimes,
    userGrowth,
    completion: {
      completed: completed.length,
      cancelled: cancelled.length,
      rate: finished ? Math.round((completed.length / finished) * 1000) / 10 : 0,
    },
    density,
    generatedAt: now.toISOString(),
  };
}
