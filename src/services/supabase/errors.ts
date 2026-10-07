import { env } from '@/config/env';
import { ApiError, errors } from '@/lib/errors';

interface ErrorLike {
  code?: string;
  message?: string;
  status?: number;
  name?: string;
}

const GENERIC = 'Something went wrong. Try again.';

/** Messages Postgres/PostgREST produce themselves (as opposed to our friendly RAISE EXCEPTION text). */
const RAW_DB_MESSAGE = /^(permission denied|new row violates|new row for relation|insufficient privilege|duplicate key|null value|invalid input|violates)/i;

/** Wording the database uses for "this can't be done in the current state". */
const CONFLICT_WORDING = /already|no longer|not enough seats|around that time|has left|filled up|is full|not available right now|not a confirmed/i;

/**
 * Convert anything thrown by supabase-js into an ApiError that is safe to render. Messages written by
 * our own SQL functions (RAISE EXCEPTION … USING ERRCODE) are friendly and pass through; anything the
 * database engine wrote itself is replaced with a generic message so schema details never reach a user.
 */
export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  const e = (error ?? {}) as ErrorLike;
  const message = typeof e.message === 'string' ? e.message : '';

  if (error instanceof TypeError || /failed to fetch|networkerror|load failed|network request failed/i.test(message)) {
    return errors.network();
  }

  const raw = RAW_DB_MESSAGE.test(message);
  switch (e.code) {
    case '28000':
    case 'PGRST301':
    case 'PGRST303':
      return errors.unauthenticated();
    case '42501':
      return raw || !message ? errors.forbidden() : errors.forbidden(message);
    case 'P0002':
    case 'PGRST116':
      return new ApiError('not_found', raw || !message ? 'That item could not be found.' : message);
    case '53400':
      return errors.rateLimited(5000);
    case 'P0001':
      if (!message || raw) return errors.validation('Please check your details and try again.');
      return CONFLICT_WORDING.test(message) ? errors.conflict(message) : errors.validation(message);
    case '23505':
      return errors.conflict('That already exists.');
    case '23503':
      return errors.notFound();
    case '23514':
    case '22P02':
    case '22003':
    case '22007':
    case '22001':
      return errors.validation('Some of those values look invalid. Please check and try again.');
    default:
      break;
  }

  if (e.status === 401 || /jwt expired|invalid jwt/i.test(message)) return errors.unauthenticated();
  if (env.isDev) console.error('[smartride] unexpected backend error', error);
  return new ApiError('unknown', GENERIC);
}
