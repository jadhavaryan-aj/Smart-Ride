import { env, type MapProviderName } from '@/config/env';
import { describeNearby, searchKnownPlaces } from '@/config/places';
import { estimateTrip } from '@/lib/routing';
import { roadRoute } from './google';
import type { LatLng, PlaceRef, VehicleType } from '@/types/domain';

/**
 * Maps abstraction. The app only ever talks to `MapServices`; the provider behind it is chosen
 * by VITE_MAP_PROVIDER (Google by default). With no API key (or if a provider call fails) it quietly
 * falls back to the offline provider, so the product never breaks because a key is missing.
 */

export interface RouteResult {
  distanceKm: number;
  durationMin: number;
  /** Polyline for display and (when available) for matching. */
  geometry: LatLng[];
  provider: MapProviderName;
}

export interface GeocodingService {
  search(query: string, options?: { limit?: number; near?: LatLng; signal?: AbortSignal }): Promise<PlaceRef[]>;
  reverse(point: LatLng, signal?: AbortSignal): Promise<PlaceRef>;
}

export interface RoutingService {
  route(points: readonly LatLng[], vehicle: VehicleType, departAt: Date, signal?: AbortSignal): Promise<RouteResult>;
}

export interface MapServices {
  provider: MapProviderName;
  geocoder: GeocodingService;
  routing: RoutingService;
}

/* ------------------------------------------------------------------ offline */

export const mockMapServices: MapServices = {
  provider: 'mock',
  geocoder: {
    async search(query, options) {
      return searchKnownPlaces(query, options?.limit ?? 6).map((place) => ({ id: place.id, name: place.name, lat: place.lat, lng: place.lng }));
    },
    async reverse(point) {
      return { name: describeNearby(point), lat: point.lat, lng: point.lng };
    },
  },
  routing: {
    async route(points, vehicle, departAt) {
      const trip = estimateTrip(points, vehicle, departAt);
      return { ...trip, geometry: [...points], provider: 'mock' };
    },
  },
};

/* ------------------------------------------------------------------- Google */

/**
 * Place search stays on the offline campus gazetteer (Google's geocoder is not callable from the
 * browser without extra libraries and billing); routing uses real roads and live traffic, which is what
 * makes the distance, duration and fare suggestion in the offer wizard match the map.
 */
function createGoogleServices(apiKey: string): MapServices {
  return {
    provider: 'google',
    geocoder: mockMapServices.geocoder,
    routing: {
      async route(points, vehicle, departAt) {
        const road = await roadRoute(apiKey, points, departAt);
        if (!road || road.distanceM < 100) return mockMapServices.routing.route(points, vehicle, departAt);
        return {
          distanceKm: Math.round((road.distanceM / 1000) * 10) / 10,
          durationMin: Math.max(5, Math.round(road.durationS / 60)),
          geometry: road.path,
          provider: 'google',
        };
      },
    },
  };
}

/* ------------------------------------------------------------------- Mapbox */

interface MapboxGeocodeFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: { name?: string; place_formatted?: string };
}

interface MapboxDirectionsResponse {
  routes?: Array<{ distance: number; duration: number; geometry: { coordinates: Array<[number, number]> } }>;
}

function createMapboxServices(token: string): MapServices {
  const campus = { lat: env.collegeLat ?? 17.5397, lng: env.collegeLng ?? 78.3866 };

  return {
    provider: 'mapbox',
    geocoder: {
      async search(query, options) {
        const near = options?.near ?? campus;
        const url = new URL('https://api.mapbox.com/search/geocode/v6/forward');
        url.searchParams.set('q', query);
        url.searchParams.set('limit', String(options?.limit ?? 6));
        url.searchParams.set('country', 'in');
        url.searchParams.set('proximity', `${near.lng},${near.lat}`);
        url.searchParams.set('access_token', token);
        try {
          const response = await fetch(url, { signal: options?.signal });
          if (!response.ok) throw new Error(`geocode ${response.status}`);
          const data = (await response.json()) as { features?: MapboxGeocodeFeature[] };
          const remote = (data.features ?? []).flatMap((feature): PlaceRef[] => {
            const coordinates = feature.geometry?.coordinates;
            const name = feature.properties?.name;
            if (!coordinates || !name) return [];
            const area = feature.properties?.place_formatted;
            return [{ name: area ? `${name}, ${area.split(',')[0]}` : name, lat: coordinates[1], lng: coordinates[0] }];
          });
          return remote.length > 0 ? remote : mockMapServices.geocoder.search(query, options);
        } catch {
          return mockMapServices.geocoder.search(query, options);
        }
      },
      async reverse(point, signal) {
        const url = new URL('https://api.mapbox.com/search/geocode/v6/reverse');
        url.searchParams.set('longitude', String(point.lng));
        url.searchParams.set('latitude', String(point.lat));
        url.searchParams.set('access_token', token);
        try {
          const response = await fetch(url, { signal });
          if (!response.ok) throw new Error(`reverse ${response.status}`);
          const data = (await response.json()) as { features?: MapboxGeocodeFeature[] };
          const name = data.features?.[0]?.properties?.name;
          return name ? { name, lat: point.lat, lng: point.lng } : mockMapServices.geocoder.reverse(point);
        } catch {
          return mockMapServices.geocoder.reverse(point);
        }
      },
    },
    routing: {
      async route(points, vehicle, departAt, signal) {
        const profile = vehicle === 'bike' ? 'driving' : 'driving';
        const coordinates = points.map((p) => `${p.lng},${p.lat}`).join(';');
        const url = new URL(`https://api.mapbox.com/directions/v5/mapbox/${profile}-traffic/${coordinates}`);
        url.searchParams.set('geometries', 'geojson');
        url.searchParams.set('overview', 'full');
        url.searchParams.set('access_token', token);
        try {
          const response = await fetch(url, { signal });
          if (!response.ok) throw new Error(`directions ${response.status}`);
          const data = (await response.json()) as MapboxDirectionsResponse;
          const route = data.routes?.[0];
          if (!route) throw new Error('no route');
          return {
            distanceKm: Math.round((route.distance / 1000) * 10) / 10,
            durationMin: Math.max(5, Math.round(route.duration / 60)),
            geometry: route.geometry.coordinates.map(([lng, lat]) => ({ lat, lng })),
            provider: 'mapbox',
          };
        } catch {
          return mockMapServices.routing.route(points, vehicle, departAt);
        }
      },
    },
  };
}

let cached: MapServices | null = null;

export function getMapServices(): MapServices {
  if (!cached) {
    if (env.mapProvider === 'google' && env.googleMapsKey) cached = createGoogleServices(env.googleMapsKey);
    else if (env.mapProvider === 'mapbox' && env.mapApiKey) cached = createMapboxServices(env.mapApiKey);
    else {
      if (env.mapProviderRequested === 'mapbox' && env.isDev) {
        console.info('[SmartRide] VITE_MAP_PROVIDER=mapbox but VITE_MAP_API_KEY is missing — using the offline map.');
      }
      cached = mockMapServices;
    }
  }
  return cached;
}
