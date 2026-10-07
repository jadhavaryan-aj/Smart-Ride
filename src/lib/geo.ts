import type { LatLng } from '@/types/domain';

const EARTH_RADIUS_M = 6_371_008.8;
const toRad = (deg: number) => (deg * Math.PI) / 180;
const toDeg = (rad: number) => (rad * 180) / Math.PI;

export function haversineMeters(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial compass bearing from `from` to `to`, 0–360°. */
export function bearingDegrees(from: LatLng, to: LatLng): number {
  const lat1 = toRad(from.lat);
  const lat2 = toRad(to.lat);
  const dLng = toRad(to.lng - from.lng);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function destinationPoint(from: LatLng, bearing: number, distanceM: number): LatLng {
  const angular = distanceM / EARTH_RADIUS_M;
  const theta = toRad(bearing);
  const lat1 = toRad(from.lat);
  const lng1 = toRad(from.lng);
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(angular) + Math.cos(lat1) * Math.sin(angular) * Math.cos(theta));
  const lng2 =
    lng1 +
    Math.atan2(
      Math.sin(theta) * Math.sin(angular) * Math.cos(lat1),
      Math.cos(angular) - Math.sin(lat1) * Math.sin(lat2),
    );
  return { lat: toDeg(lat2), lng: ((toDeg(lng2) + 540) % 360) - 180 };
}

/** Smallest absolute difference between two compass bearings (0–180°). */
export function bearingDifference(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
}

/** Equirectangular projection to metres, centred on `origin`. Accurate for city-scale distances. */
function toLocalXY(point: LatLng, origin: LatLng): { x: number; y: number } {
  return {
    x: toRad(point.lng - origin.lng) * Math.cos(toRad(origin.lat)) * EARTH_RADIUS_M,
    y: toRad(point.lat - origin.lat) * EARTH_RADIUS_M,
  };
}

export interface SegmentProjection {
  point: LatLng;
  /** Position on the segment, 0 (at a) – 1 (at b). */
  t: number;
  distanceM: number;
}

export function projectOnSegment(p: LatLng, a: LatLng, b: LatLng): SegmentProjection {
  const start = toLocalXY(a, p);
  const end = toLocalXY(b, p);
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSq = dx * dx + dy * dy;
  const rawT = lengthSq === 0 ? 0 : -(start.x * dx + start.y * dy) / lengthSq;
  const t = Math.max(0, Math.min(1, rawT));
  return {
    point: { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t },
    t,
    distanceM: Math.hypot(start.x + t * dx, start.y + t * dy),
  };
}

export function cumulativeLengths(line: readonly LatLng[]): number[] {
  const lengths = [0];
  for (let i = 1; i < line.length; i += 1) {
    lengths.push(lengths[i - 1]! + haversineMeters(line[i - 1]!, line[i]!));
  }
  return lengths;
}

export function polylineLengthM(line: readonly LatLng[]): number {
  return cumulativeLengths(line).at(-1) ?? 0;
}

export interface PolylineProjection {
  /** Shortest distance from the point to the polyline. */
  distanceM: number;
  /** Distance travelled along the polyline to reach the closest point. */
  alongM: number;
  point: LatLng;
  segmentIndex: number;
}

export function projectOnPolyline(p: LatLng, line: readonly LatLng[]): PolylineProjection {
  if (line.length === 0) throw new Error('Cannot project onto an empty polyline');
  const first = line[0]!;
  if (line.length === 1) {
    return { distanceM: haversineMeters(p, first), alongM: 0, point: first, segmentIndex: 0 };
  }
  const cumulative = cumulativeLengths(line);
  let best: PolylineProjection | null = null;
  for (let i = 0; i < line.length - 1; i += 1) {
    const projection = projectOnSegment(p, line[i]!, line[i + 1]!);
    if (best === null || projection.distanceM < best.distanceM) {
      const segmentLength = cumulative[i + 1]! - cumulative[i]!;
      best = {
        distanceM: projection.distanceM,
        alongM: cumulative[i]! + projection.t * segmentLength,
        point: projection.point,
        segmentIndex: i,
      };
    }
  }
  return best as PolylineProjection;
}

export function distanceToPolylineM(p: LatLng, line: readonly LatLng[]): number {
  return projectOnPolyline(p, line).distanceM;
}

export function pointAtDistance(
  line: readonly LatLng[],
  distanceM: number,
): { point: LatLng; bearing: number; segmentIndex: number } {
  if (line.length === 0) throw new Error('Cannot sample an empty polyline');
  if (line.length === 1) return { point: line[0]!, bearing: 0, segmentIndex: 0 };
  const cumulative = cumulativeLengths(line);
  const total = cumulative[cumulative.length - 1]!;
  const target = Math.max(0, Math.min(total, distanceM));
  let index = 0;
  while (index < line.length - 2 && cumulative[index + 1]! < target) index += 1;
  const segmentLength = cumulative[index + 1]! - cumulative[index]!;
  const t = segmentLength === 0 ? 0 : (target - cumulative[index]!) / segmentLength;
  const a = line[index]!;
  const b = line[index + 1]!;
  return {
    point: { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t },
    bearing: bearingDegrees(a, b),
    segmentIndex: index,
  };
}

/** `count` points along a→b at i/count for i in 1..count (start excluded, end included). */
export function sampleSegment(a: LatLng, b: LatLng, count: number): LatLng[] {
  const points: LatLng[] = [];
  for (let i = 1; i <= count; i += 1) {
    const t = i / count;
    points.push({ lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t });
  }
  return points;
}

export interface Bounds {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

export function boundsOf(points: readonly LatLng[]): Bounds {
  if (points.length === 0) return { minLat: 0, maxLat: 0, minLng: 0, maxLng: 0 };
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const point of points) {
    minLat = Math.min(minLat, point.lat);
    maxLat = Math.max(maxLat, point.lat);
    minLng = Math.min(minLng, point.lng);
    maxLng = Math.max(maxLng, point.lng);
  }
  return { minLat, maxLat, minLng, maxLng };
}

export interface Projector {
  width: number;
  height: number;
  project: (point: LatLng) => { x: number; y: number };
  unproject: (x: number, y: number) => LatLng;
  /** Pixels per metre at the map centre. */
  pixelsPerMeter: number;
}

/**
 * Fit `bounds` inside a width×height viewport with padding, preserving aspect ratio.
 * Used by the offline SVG map; a real maps SDK does this internally.
 */
export function createProjector(bounds: Bounds, width: number, height: number, padding: number): Projector {
  const centerLat = (bounds.minLat + bounds.maxLat) / 2;
  const centerLng = (bounds.minLng + bounds.maxLng) / 2;
  const center = { lat: centerLat, lng: centerLng };
  const topRight = toLocalXY({ lat: bounds.maxLat, lng: bounds.maxLng }, center);
  const bottomLeft = toLocalXY({ lat: bounds.minLat, lng: bounds.minLng }, center);
  const spanX = Math.max(topRight.x - bottomLeft.x, 400);
  const spanY = Math.max(topRight.y - bottomLeft.y, 400);
  const scale = Math.min((width - padding * 2) / spanX, (height - padding * 2) / spanY);
  const cosLat = Math.cos(toRad(centerLat));
  return {
    width,
    height,
    pixelsPerMeter: scale,
    project(point) {
      const local = toLocalXY(point, center);
      return { x: width / 2 + local.x * scale, y: height / 2 - local.y * scale };
    },
    unproject(x, y) {
      const metersX = (x - width / 2) / scale;
      const metersY = -(y - height / 2) / scale;
      return {
        lat: centerLat + toDeg(metersY / EARTH_RADIUS_M),
        lng: centerLng + toDeg(metersX / (EARTH_RADIUS_M * cosLat)),
      };
    },
  };
}

export function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.max(10, Math.round(meters / 10) * 10)} m`;
  const km = meters / 1000;
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} km`;
}

export function roundTo(value: number, step: number): number {
  return Math.round(value / step) * step;
}
