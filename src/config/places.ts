import { campusConfig } from './campus';
import type { LatLng, PlaceRef } from '@/types/domain';
import { haversineMeters } from '@/lib/geo';

/**
 * Built-in gazetteer for the Hyderabad north-west corridor. Powers the offline
 * (mock) geocoder, pickup-point recommendations and the demo seed. Coordinates are
 * approximate and intended for demo purposes — connect a real maps provider for
 * production-grade geocoding.
 */

export type PlaceKind = 'campus' | 'area' | 'metro' | 'rail' | 'landmark';

export interface KnownPlace extends PlaceRef {
  id: string;
  kind: PlaceKind;
  aliases?: string[];
}

const campus = campusConfig.collegeLocation;

export const KNOWN_PLACES: readonly KnownPlace[] = [
  { id: campus.id, name: campus.name, lat: campus.lat, lng: campus.lng, kind: 'campus', aliases: ['vnr', 'vnr vjiet', 'vignana jyothi', 'college', 'campus'] },
  { id: 'bachupally', name: 'Bachupally X Roads', lat: 17.5425, lng: 78.3722, kind: 'landmark', aliases: ['bachupally'] },
  { id: 'nizampet', name: 'Nizampet X Roads', lat: 17.5168, lng: 78.3858, kind: 'landmark', aliases: ['nizampet'] },
  { id: 'pragathi-nagar', name: 'Pragathi Nagar', lat: 17.5196, lng: 78.3918, kind: 'area' },
  { id: 'miyapur', name: 'Miyapur Metro Station', lat: 17.4968, lng: 78.3579, kind: 'metro', aliases: ['miyapur'] },
  { id: 'chandanagar', name: 'Chandanagar', lat: 17.4925, lng: 78.3265, kind: 'area' },
  { id: 'lingampally', name: 'Lingampally Railway Station', lat: 17.4936, lng: 78.3159, kind: 'rail', aliases: ['lingampally'] },
  { id: 'nallagandla', name: 'Nallagandla', lat: 17.474, lng: 78.305, kind: 'area' },
  { id: 'tellapur', name: 'Tellapur', lat: 17.4585, lng: 78.279, kind: 'area' },
  { id: 'hafeezpet', name: 'Hafeezpet', lat: 17.4838, lng: 78.356, kind: 'area' },
  { id: 'kondapur', name: 'Kondapur', lat: 17.463, lng: 78.364, kind: 'area' },
  { id: 'gachibowli', name: 'Gachibowli', lat: 17.4401, lng: 78.3489, kind: 'area' },
  { id: 'hitec-city', name: 'HITEC City Metro Station', lat: 17.4435, lng: 78.3772, kind: 'metro', aliases: ['hitech city', 'hitec city'] },
  { id: 'madhapur', name: 'Madhapur', lat: 17.4486, lng: 78.3908, kind: 'area' },
  { id: 'financial-district', name: 'Financial District', lat: 17.4172, lng: 78.3433, kind: 'area' },
  { id: 'kphb', name: 'KPHB Colony Metro Station', lat: 17.4933, lng: 78.399, kind: 'metro', aliases: ['kphb', 'kphb colony'] },
  { id: 'jntu', name: 'JNTU College Metro Station', lat: 17.4966, lng: 78.3914, kind: 'metro', aliases: ['jntu', 'jntuh'] },
  { id: 'kukatpally', name: 'Kukatpally', lat: 17.4849, lng: 78.4138, kind: 'area', aliases: ['kukatpally metro'] },
];

const byId = new Map(KNOWN_PLACES.map((place) => [place.id, place]));

export function findKnownPlace(id: string): KnownPlace | undefined {
  return byId.get(id);
}

export function requireKnownPlace(id: string): KnownPlace {
  const place = byId.get(id);
  if (!place) throw new Error(`Unknown place id: ${id}`);
  return place;
}

export function toPlaceRef(place: KnownPlace): PlaceRef {
  return { id: place.id, name: place.name, lat: place.lat, lng: place.lng };
}

/** Points a driver can plausibly stop at to collect passengers (never areas/campus). */
export const PICKUP_LANDMARKS: readonly KnownPlace[] = KNOWN_PLACES.filter((place) =>
  ['metro', 'rail', 'landmark'].includes(place.kind),
);

export function searchKnownPlaces(query: string, limit = 6): KnownPlace[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const scored: Array<{ place: KnownPlace; score: number }> = [];
  for (const place of KNOWN_PLACES) {
    const haystacks = [place.name.toLowerCase(), ...(place.aliases ?? [])];
    let best = 0;
    for (const text of haystacks) {
      if (text === q) best = Math.max(best, 100);
      else if (text.startsWith(q)) best = Math.max(best, 80);
      else if (text.split(/\s+/).some((word) => word.startsWith(q))) best = Math.max(best, 65);
      else if (text.includes(q)) best = Math.max(best, 45);
    }
    if (best > 0) scored.push({ place, score: best });
  }
  return scored
    .sort((a, b) => b.score - a.score || a.place.name.localeCompare(b.place.name))
    .slice(0, limit)
    .map((entry) => entry.place);
}

export function nearestKnownPlace(point: LatLng): { place: KnownPlace; distanceM: number } {
  let best = KNOWN_PLACES[0]!;
  let bestDistance = Infinity;
  for (const place of KNOWN_PLACES) {
    const distance = haversineMeters(point, place);
    if (distance < bestDistance) {
      best = place;
      bestDistance = distance;
    }
  }
  return { place: best, distanceM: bestDistance };
}

/** Human label for an arbitrary coordinate, e.g. "Near Miyapur (450 m)". */
export function describeNearby(point: LatLng): string {
  const { place, distanceM } = nearestKnownPlace(point);
  if (distanceM < 150) return place.name;
  const label = place.name.replace(/ (Metro|Railway) Station| X Roads/, '');
  const distance = distanceM < 1000 ? `${Math.round(distanceM / 50) * 50} m` : `${(distanceM / 1000).toFixed(1)} km`;
  return `Near ${label} (${distance})`;
}
