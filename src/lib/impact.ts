import { impactConfig } from '@/config/rules';
import type { ImpactSummary, TimeSeriesPoint, VehicleType } from '@/types/domain';
import { startOfLocalDay, toLocalDateString } from './time';

/**
 * Transparent impact model. Every number the UI shows is produced here from the
 * constants in config/rules.ts — and always labelled as an estimate.
 */

export interface ImpactRecord {
  departAt: string;
  distanceKm: number;
  vehicleType: VehicleType;
  /** Passengers: seats occupied. Drivers: passengers carried. */
  seatsShared: number;
  role: 'driver' | 'passenger';
}

export interface RideImpact {
  vehiclesAvoided: number;
  distanceSharedKm: number;
  co2AvoidedKg: number;
}

export function calculateRideImpact(record: ImpactRecord): RideImpact {
  const seats = Math.max(0, record.seatsShared);
  const distanceSharedKm = record.distanceKm * seats;
  const co2AvoidedKg = distanceSharedKm * impactConfig.emissionFactorKgPerKm[record.vehicleType];
  return { vehiclesAvoided: seats, distanceSharedKm, co2AvoidedKg };
}

export function summarizeImpact(records: readonly ImpactRecord[], now: Date = new Date(), weeks = 8): ImpactSummary {
  let vehiclesAvoided = 0;
  let distanceSharedKm = 0;
  let co2AvoidedKg = 0;
  const weeklyBuckets = new Map<string, number>();

  const weekStart = (date: Date): Date => {
    const start = startOfLocalDay(date);
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    return start;
  };
  const currentWeek = weekStart(now);
  const labels: string[] = [];
  for (let i = weeks - 1; i >= 0; i -= 1) {
    const start = new Date(currentWeek);
    start.setDate(start.getDate() - i * 7);
    const key = toLocalDateString(start);
    labels.push(key);
    weeklyBuckets.set(key, 0);
  }

  for (const record of records) {
    const impact = calculateRideImpact(record);
    vehiclesAvoided += impact.vehiclesAvoided;
    distanceSharedKm += impact.distanceSharedKm;
    co2AvoidedKg += impact.co2AvoidedKg;
    const key = toLocalDateString(weekStart(new Date(record.departAt)));
    if (weeklyBuckets.has(key)) weeklyBuckets.set(key, (weeklyBuckets.get(key) ?? 0) + 1);
  }

  const weekly: TimeSeriesPoint[] = labels.map((key) => {
    const [, month, day] = key.split('-');
    return { label: `${Number(day)}/${Number(month)}`, value: weeklyBuckets.get(key) ?? 0 };
  });

  return {
    sharedRides: records.length,
    vehiclesAvoided,
    distanceSharedKm: Math.round(distanceSharedKm * 10) / 10,
    co2AvoidedKg: Math.round(co2AvoidedKg * 10) / 10,
    weekly,
  };
}
