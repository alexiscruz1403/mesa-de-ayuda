import { z } from 'zod';

/** Version prefix of every REST route (SPEC §6). */
export const API_PREFIX = '/api/v1';

/** One field-level problem inside an error response. */
export const apiErrorDetailSchema = z.object({
  path: z.string(),
  message: z.string(),
});

/** Uniform error body (SPEC §5.3): `{ error: { code, message, details } }`. */
export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.array(apiErrorDetailSchema),
  }),
});

export type ApiErrorDetail = z.infer<typeof apiErrorDetailSchema>;
export type ApiError = z.infer<typeof apiErrorSchema>;

/** Response of `GET /api/v1/health`. */
export const healthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  db: z.enum(['up', 'down']),
  /** Redis: optional, so `down` does not degrade the service. */
  cache: z.enum(['ok', 'down', 'off']),
  uptime: z.number().nonnegative(),
  version: z.string(),
  timestamp: z.iso.datetime(),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;
