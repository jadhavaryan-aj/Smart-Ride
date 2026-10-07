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

const supabaseUrl = text(import.meta.env.VITE_SUPABASE_URL);
const supabaseAnonKey = text(import.meta.env.VITE_SUPABASE_ANON_KEY);
const supabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);
const forcedDemo = text(import.meta.env.VITE_DEMO_MODE)?.toLowerCase();

export type MapProviderName = 'mock' | 'mapbox' | 'google';

const requestedMapProvider = text(import.meta.env.VITE_MAP_PROVIDER)?.toLowerCase();
const mapApiKey = text(import.meta.env.VITE_MAP_API_KEY);
const googleMapsKey = text(import.meta.env.VITE_GOOGLE_MAPS_API_KEY);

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
  supabaseUrl,
  supabaseAnonKey,
  supabaseConfigured,
  /** Demo mode = browser-persisted backend with seeded data. Default when Supabase is not configured. */
  demoMode: forcedDemo === 'true' || !supabaseConfigured,
  demoLatencyMs: numeric(import.meta.env.VITE_DEMO_LATENCY_MS) ?? 120,
  mapProvider: resolveMapProvider(),
  mapApiKey,
  mapProviderRequested: requestedMapProvider ?? 'google',
  googleMapsKey,
  /** Cloud map ID for Google's advanced markers. DEMO_MAP_ID works for development; create your own for production. */
  googleMapId: text(import.meta.env.VITE_GOOGLE_MAP_ID) ?? 'DEMO_MAP_ID',
  /** Shows the clearly-marked "verify instantly" shortcut on a Supabase backend (the database must also have demo_mode on). */
  enableDemoVerification: text(import.meta.env.VITE_ENABLE_DEMO_VERIFICATION)?.toLowerCase() === 'true',
  campusEmailDomains: list(import.meta.env.VITE_CAMPUS_EMAIL_DOMAINS),
  collegeLat: numeric(import.meta.env.VITE_COLLEGE_LAT),
  collegeLng: numeric(import.meta.env.VITE_COLLEGE_LNG),
  isDev: import.meta.env.DEV,
} as const;
