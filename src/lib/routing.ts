import { trafficConfig } from '@/config/rules';
import type { LatLng, PlaceRef, RideStop, VehicleType } from '@/types/domain';
import { cumulativeLengths, haversineMeters, polylineLengthM } from './geo';

/** Offline trip estimator. A real routing provider replaces this via lib/maps. */

export function isPeakHour(at: Date): boolean {
  const hour = at.getHours() + at.getMinutes() / 60;
  return trafficConfig.peakHours.some(([start, end]) => hour >= start && hour < end);
}

export function averageSpeedKmh(vehicle: VehicleType, at: Date): number {
  const speeds = trafficConfig.speedKmh[vehicle];
  return isPeakHour(at) ? speeds.peak : speeds.offPeak;
}

export interface TripEstimate {
  distanceKm: number;
  durationMin: number;
}

export function estimateRoadDistanceM(a: LatLng, b: LatLng): number {
  return haversineMeters(a, b) * trafficConfig.circuity;
}

export function estimateTrip(points: readonly LatLng[], vehicle: VehicleType, at: Date): TripEstimate {
  const roadMeters = polylineLengthM(points) * trafficConfig.circuity;
  const distanceKm = roadMeters / 1000;
  const drivingMin = (distanceKm / averageSpeedKmh(vehicle, at)) * 60;
  const dwellMin = Math.max(0, points.length - 2) * 1.5;
  return {
    distanceKm: Math.round(distanceKm * 10) / 10,
    durationMin: Math.max(5, Math.round(drivingMin + dwellMin)),
  };
}

export function estimateWalkingMinutes(meters: number): number {
  return Math.max(1, Math.round(meters / trafficConfig.walkingMetersPerMinute));
}

export function estimateDriveMinutes(meters: number, vehicle: VehicleType, at: Date): number {
  return (meters / 1000 / averageSpeedKmh(vehicle, at)) * 60;
}

export interface StopInput extends PlaceRef {
  kind: RideStop['kind'];
  position: number;
  etaOffsetMin: number;
}

/** Order stops and spread the trip duration across them proportionally to distance along the route. */
export function buildStopInputs(
  origin: PlaceRef,
  via: readonly PlaceRef[],
  destination: PlaceRef,
  durationMin: number,
): StopInput[] {
  const ordered: PlaceRef[] = [origin, ...via, destination];
  const lengths = cumulativeLengths(ordered);
  const total = lengths.at(-1) || 1;
  return ordered.map((place, index) => ({
    id: place.id,
    name: place.name,
    lat: place.lat,
    lng: place.lng,
    kind: index === 0 ? 'origin' : index === ordered.length - 1 ? 'destination' : 'stop',
    position: index,
    etaOffsetMin: Math.round((lengths[index]! / total) * durationMin),
  }));
}
