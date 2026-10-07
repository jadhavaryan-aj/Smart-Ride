import { campusConfig } from '@/config/campus';
import { nearestKnownPlace } from '@/config/places';
import { haversineMeters, projectOnPolyline } from '@/lib/geo';
import type { LatLng } from '@/types/domain';
import type { MapRoute, MapViewProps } from './MockMap';

/**
 * URL building for Google's keyless route embed (see GoogleEmbedMap). It shows Google's tiles and
 * a road route for one trip, but it cannot take custom overlays — so it is only used for views that are
 * exactly one route (ride details, the live ride, the offer-ride preview). Views that need markers with
 * labels, several routes, tap-to-pick or heat cells use the offline map until a key is configured.
 */

/** A driver this far (m) before a pickup still has it ahead of them. */
const PICKUP_AHEAD_M = 100;
const MAX_VIA = 8;

/** A point closer than this to a gazetteer place is that place. */
const KNOWN_PLACE_M = 60;

const coordinates = (p: LatLng) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;

/**
 * How to name a point to Google. Raw coordinates are reverse-geocoded to whatever shop happens to be
 * nearest ("Anirudh Wall Designs"), so places we know by name are sent by name — the pins then read
 * "Nallagandla" and the college, not a random business. Anything else goes by coordinates.
 */
function q(p: LatLng): string {
  const { place, distanceM } = nearestKnownPlace(p);
  if (distanceM > KNOWN_PLACE_M) return coordinates(p);
  if (place.kind === 'campus') return `${campusConfig.collegeName}, ${campusConfig.city}`;
  return `${place.name}, ${campusConfig.city}`;
}

type EmbedInput = Pick<MapViewProps, 'routes' | 'markers' | 'driver' | 'density' | 'onPick' | 'focusRouteId'>;

/** The one route the embed will draw: the focused one, or the only one there is. */
function pickRoute(props: EmbedInput): MapRoute | null {
  const lines = (props.routes ?? []).filter((route) => route.points.length >= 2);
  if (props.focusRouteId) return lines.find((route) => route.id === props.focusRouteId) ?? null;
  return lines.length === 1 ? lines[0]! : null;
}

/** Whether Google's keyless embed can stand in for this map. */
export function canEmbed(props: EmbedInput): boolean {
  if (props.onPick || props.density?.length) return false;
  return pickRoute(props) !== null;
}

export function embedUrl(props: EmbedInput): string | null {
  const route = pickRoute(props);
  if (!canEmbed(props) || !route) return null;
  const path = route.points;
  const destination = path[path.length - 1]!;

  let origin = path[0]!;
  let via = path.slice(1, -1);
  if (props.driver) {
    // Show the road from the driver's current position, passing the passenger's pickup only while it is still ahead.
    origin = props.driver.position;
    const pickup = (props.markers ?? []).find((m) => m.kind === 'pickup' || m.kind === 'me')?.position;
    const ahead = pickup && projectOnPolyline(pickup, path).alongM > projectOnPolyline(origin, path).alongM + PICKUP_AHEAD_M;
    via = pickup && ahead ? [pickup] : [];
  }
  // Google's own "A to B to C" syntax; a degenerate trip (A = B) would draw nothing, so nudge it into a pin.
  if (haversineMeters(origin, destination) < 30 && via.length === 0) return `https://www.google.com/maps?q=${encodeURIComponent(q(destination))}&z=16&output=embed&hl=en`;
  const stops = [...via.slice(0, MAX_VIA), destination].map((p) => encodeURIComponent(q(p))).join('+to:');
  return `https://www.google.com/maps?saddr=${encodeURIComponent(q(origin))}&daddr=${stops}&dirflg=d&output=embed&hl=en`;
}

