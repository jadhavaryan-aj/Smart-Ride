import { env } from '@/config/env';
import type { SmartRideApi } from '@/types/api';
import { createLocalApi } from './local';

/**
 * Chooses the backend at startup:
 *  - Supabase when VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY are set (and demo mode is not forced)
 *  - the local demo backend otherwise.
 * Both implement the same `SmartRideApi`, so no screen knows which one it is talking to.
 */
export async function createApi(): Promise<SmartRideApi> {
  if (!env.demoMode && env.supabaseConfigured) {
    const { createSupabaseApi } = await import('./supabase');
    return createSupabaseApi();
  }
  return createLocalApi({ latencyMs: env.demoLatencyMs });
}
