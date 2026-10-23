/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_DEMO_MODE?: string;
  readonly VITE_DEMO_LATENCY_MS?: string;
  readonly VITE_MAP_PROVIDER?: string;
  readonly VITE_MAP_API_KEY?: string;
  readonly VITE_GOOGLE_MAPS_API_KEY?: string;
  readonly VITE_GOOGLE_MAP_ID?: string;
  readonly VITE_ENABLE_DEMO_VERIFICATION?: string;
  readonly VITE_CAMPUS_EMAIL_DOMAINS?: string;
  readonly VITE_COLLEGE_LAT?: string;
  readonly VITE_COLLEGE_LNG?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
