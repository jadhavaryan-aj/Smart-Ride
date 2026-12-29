const settings = import.meta.env ?? (globalThis as typeof globalThis & { process: { env: ImportMetaEnv } }).process.env;
/**
 * Single place where build-time environment variables are read and normalised.
 * Only VITE_* values reach the browser — never put secrets (service-role keys,
 * database passwords, private tokens) in here.
 */

function text(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function numeric(value: string | undefined): number | undefined {
  const raw = text(value);
  if (raw === undefined) return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function list(value: string | undefined): string[] | undefined {
  const raw = text(value);
  if (!raw) return undefined;
  const items = raw
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  return items.length ? items : undefined;
}


export type MapProviderName = 'mock' | 'mapbox' | 'google';

const requestedMapProvider = text(settings.VITE_MAP_PROVIDER)?.toLowerCase();
const mapApiKey = text(settings.VITE_MAP_API_KEY);
const googleMapsKey = text(settings.VITE_GOOGLE_MAPS_API_KEY);

/**
 * Google Maps is the default. With a key the full Maps JavaScript API is used (road routes, live driver
 * marker, tap-to-pick); without one, single-route views fall back to Google's keyless route embed and
 * anything that needs overlays uses the offline map. `mock` / `mapbox` can still be forced.
 */
function resolveMapProvider(): MapProviderName {
  if (requestedMapProvider === 'mock') return 'mock';
  if (requestedMapProvider === 'mapbox') return mapApiKey ? 'mapbox' : 'mock';
  return 'google';
}

export const env = {
  mapProvider: resolveMapProvider(),
  mapApiKey,
  mapProviderRequested: requestedMapProvider ?? 'google',
  googleMapsKey,
  /** Cloud map ID for Google's advanced markers. DEMO_MAP_ID works for development; create your own for production. */
  googleMapId: text(settings.VITE_GOOGLE_MAP_ID) ?? 'DEMO_MAP_ID',
  campusEmailDomains: list(settings.VITE_CAMPUS_EMAIL_DOMAINS),
  collegeLat: numeric(settings.VITE_COLLEGE_LAT),
  collegeLng: numeric(settings.VITE_COLLEGE_LNG),
  isDev: settings.DEV,
} as const;
