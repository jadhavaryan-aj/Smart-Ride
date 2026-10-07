export type ApiErrorCode =
  | 'unauthenticated'
  | 'forbidden'
  | 'not_found'
  | 'validation'
  | 'conflict'
  | 'rate_limited'
  | 'network'
  | 'unknown';

/**
 * Errors thrown by the service layer. `message` is always safe to show to a user —
 * adapters must never put raw database or stack-trace text in it.
 */
export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly fieldErrors?: Record<string, string>;
  readonly retryAfterMs?: number;

  constructor(
    code: ApiErrorCode,
    message: string,
    options: { fieldErrors?: Record<string, string>; retryAfterMs?: number } = {},
  ) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.fieldErrors = options.fieldErrors;
    this.retryAfterMs = options.retryAfterMs;
  }
}

export const errors = {
  unauthenticated: () => new ApiError('unauthenticated', 'Please sign in to continue.'),
  forbidden: (message = "You don't have permission to do that.") => new ApiError('forbidden', message),
  notFound: (what = 'That item') => new ApiError('not_found', `${what} could not be found.`),
  validation: (message: string, fieldErrors?: Record<string, string>) =>
    new ApiError('validation', message, { fieldErrors }),
  conflict: (message: string) => new ApiError('conflict', message),
  rateLimited: (retryAfterMs: number) =>
    new ApiError('rate_limited', 'You are doing that too quickly. Please wait a moment and try again.', {
      retryAfterMs,
    }),
  network: () => new ApiError('network', 'Something went wrong. Try again.'),
};

const GENERIC_MESSAGE = 'Something went wrong. Try again.';

/** Convert anything thrown into a message that is safe to render. */
export function toUserMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return GENERIC_MESSAGE;
}

export function isApiError(error: unknown, code?: ApiErrorCode): error is ApiError {
  return error instanceof ApiError && (code === undefined || error.code === code);
}
