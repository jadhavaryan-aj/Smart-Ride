import { errors } from '@/lib/errors';
import { createRateLimiter } from '@/lib/rateLimit';
import type { SmartRideApi } from '@/types/api';
import { createAuthService, createProfileService, createVerificationService } from './accounts';
import { createAdminService } from './admin';
import { createBrowserClient } from './client';
import {
  createMessageService,
  createNotificationService,
  createRatingService,
  createReportService,
  createSafetyService,
} from './community';
import type { SupabaseContext } from './db';
import { toApiError } from './errors';
import { createRealtimeService } from './realtime';
import { createLiveService, createRequestService, createRideService } from './rides';

/**
 * The Supabase implementation of `SmartRideApi`. Reads go through Row Level Security; every multi-step
 * change calls a SECURITY DEFINER function (supabase/migrations/*_functions.sql). Nothing here is trusted
 * by the database — the browser is just another client.
 */
export function createSupabaseApi(): SmartRideApi {
  const client = createBrowserClient();

  const ctx: SupabaseContext = {
    client,
    limiter: createRateLimiter(),
    async requireUserId() {
      const { data, error } = await client.auth.getSession();
      if (error) throw toApiError(error);
      const id = data.session?.user.id;
      if (!id) throw errors.unauthenticated();
      return id;
    },
  };

  return {
    mode: 'supabase',
    auth: createAuthService(ctx),
    profiles: createProfileService(ctx),
    verification: createVerificationService(ctx),
    rides: createRideService(ctx),
    requests: createRequestService(ctx),
    messages: createMessageService(ctx),
    notifications: createNotificationService(ctx),
    ratings: createRatingService(ctx),
    reports: createReportService(ctx),
    safety: createSafetyService(ctx),
    live: createLiveService(ctx),
    admin: createAdminService(ctx),
    realtime: createRealtimeService(client),
  };
}
