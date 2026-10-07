import type { LatLng } from '@/types/domain';

/**
 * Google Maps JavaScript API plumbing shared by the map renderer and the routing service:
 * one-time script loading, auth-failure detection, and cached road routes from the Directions
 * service. Everything degrades quietly — if the key is wrong, restricted, or the Directions API is
 * not enabled, callers get `null` and fall back to straight lines / local estimates.
 */

type AuthListener = () => void;

const CALLBACK = '__smartrideGoogleMapsReady';

let loader: Promise<typeof google.maps> | null = null;
let authFailed = false;
const authListeners = new Set<AuthListener>();

declare global {
  interface Window {
    gm_authFailure?: () => void;
  }
}

/** Google reports bad keys / referrer restrictions / disabled billing through this global hook. */
function installAuthHook(): void {
  window.gm_authFailure = () => {
    authFailed = true;
    authListeners.forEach((listener) => listener());
  };
}

export function hasGoogleAuthFailed(): boolean {
  return authFailed;
}

/** Subscribe to key/authorisation failures. Returns an unsubscribe function. */
export function onGoogleAuthFailure(listener: AuthListener): () => void {
  authListeners.add(listener);
  if (authFailed) listener();
  return () => authListeners.delete(listener);
}

export function loadGoogleMaps(apiKey: string): Promise<typeof google.maps> {
  if (typeof window === 'undefined') return Promise.reject(new Error('Google Maps needs a browser.'));
  if (typeof window.google?.maps?.importLibrary === 'function') return Promise.resolve(window.google.maps);
  loader ??= new Promise<typeof google.maps>((resolve, reject) => {
    installAuthHook();
    (window as unknown as Record<string, unknown>)[CALLBACK] = () => {
      if (window.google?.maps) resolve(window.google.maps);
      else reject(new Error('Google Maps did not initialise.'));
    };
    const script = document.createElement('script');
    const params = new URLSearchParams({ key: apiKey, v: 'weekly', loading: 'async', callback: CALLBACK, language: 'en', region: 'IN' });
    script.src = `https://maps.googleapis.com/maps/api/js?${params.toString()}`;
    script.async = true;
    script.onerror = () => {
      loader = null;
      script.remove();
      reject(new Error('Google Maps failed to load.'));
    };
    document.head.appendChild(script);
  });
  return loader;
}

/* ---------------------------------------------------------------- road routes */

export interface RoadRoute {
  path: LatLng[];
  distanceM: number;
  durationS: number;
}

const MAX_POINTS = 10;
const routeCache = new Map<string, Promise<RoadRoute | null>>();

/** Keep the first/last point and spread the rest, so long stop lists stay within Directions' limits. */
function downsample(points: readonly LatLng[]): LatLng[] {
  if (points.length <= MAX_POINTS) return [...points];
  const picked: LatLng[] = [];
  for (let i = 0; i < MAX_POINTS; i += 1) picked.push(points[Math.round((i * (points.length - 1)) / (MAX_POINTS - 1))]!);
  return picked;
}

function cacheKey(points: readonly LatLng[], departAt?: Date): string {
  const coordinates = points.map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join('|');
  // Traffic-aware requests are bucketed by hour so a wizard that retypes the time does not refetch every minute.
  return departAt ? `${coordinates}@${Math.floor(departAt.getTime() / 3_600_000)}` : coordinates;
}

const toLiteral = (p: LatLng): google.maps.LatLngLiteral => ({ lat: p.lat, lng: p.lng });

/** Driving route through `points` in order, following real roads. Resolves null when Google cannot supply one. */
export function roadRoute(apiKey: string, points: readonly LatLng[], departAt?: Date): Promise<RoadRoute | null> {
  const stops = downsample(points);
  if (stops.length < 2) return Promise.resolve(null);
  const key = cacheKey(stops, departAt);
  const cached = routeCache.get(key);
  if (cached) return cached;

  const request = (async (): Promise<RoadRoute | null> => {
    try {
      await loadGoogleMaps(apiKey);
      const { DirectionsService } = (await google.maps.importLibrary('routes')) as google.maps.RoutesLibrary;
      const when = departAt && departAt.getTime() > Date.now() ? departAt : new Date(Date.now() + 1000);
      const result = await new DirectionsService().route({
        origin: toLiteral(stops[0]!),
        destination: toLiteral(stops[stops.length - 1]!),
        waypoints: stops.slice(1, -1).map((location) => ({ location: toLiteral(location), stopover: true })),
        optimizeWaypoints: false,
        travelMode: google.maps.TravelMode.DRIVING,
        drivingOptions: { departureTime: when, trafficModel: google.maps.TrafficModel.BEST_GUESS },
      });
      const route = result.routes[0];
      if (!route) return null;
      const legs = route.legs;
      return {
        path: route.overview_path.map((point) => ({ lat: point.lat(), lng: point.lng() })),
        distanceM: legs.reduce((sum, leg) => sum + (leg.distance?.value ?? 0), 0),
        durationS: legs.reduce((sum, leg) => sum + (leg.duration_in_traffic?.value ?? leg.duration?.value ?? 0), 0),
      };
    } catch {
      return null;
    }
  })();
  routeCache.set(key, request);
  return request;
}
