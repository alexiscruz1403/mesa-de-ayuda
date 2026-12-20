import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { ApiError } from '@helpdesk/shared';

const body: ApiError = {
  error: {
    code: 'TOO_MANY_REQUESTS',
    message: 'Hiciste demasiados intentos. Esperá unos minutos y probá de nuevo.',
    details: [],
  },
};

export interface RateLimitOptions {
  enabled: boolean;
}

/**
 * Limits per IP for login, register and password recovery (RNF-04). Off in tests.
 * With `onlyFailures` a successful request does not count, so signing in and out with the demo
 * accounts never locks anyone out, while guessing passwords still does.
 */
export function authRateLimit(
  { enabled }: RateLimitOptions,
  limit: number,
  windowMinutes = 15,
  onlyFailures = false,
): RequestHandler {
  if (!enabled) return (_req, _res, next) => next();
  return rateLimit({
    windowMs: windowMinutes * 60_000,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skipSuccessfulRequests: onlyFailures,
    message: body,
  });
}
