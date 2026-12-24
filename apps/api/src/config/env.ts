import { readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

/** Optional variable: an empty value counts as unset (so a .env copied from the example boots). */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (v === '' ? undefined : v), schema.optional());

const secret = (name: string) =>
  optional(z.string().min(32, `${name} necesita al menos 32 caracteres`));

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4002),
  DATABASE_URL: z.url(),
  TEST_DATABASE_URL: optional(z.url()),
  /** Read cache. Without it everything is read from PostgreSQL. */
  REDIS_URL: optional(z.url()),
  JWT_ACCESS_SECRET: secret('JWT_ACCESS_SECRET'),
  JWT_REFRESH_SECRET: secret('JWT_REFRESH_SECRET'),
  ACCESS_TOKEN_TTL: z.string().default('15m'),
  REFRESH_TOKEN_TTL: z.string().default('7d'),
  WEB_ORIGIN: z.string().default('http://localhost:3002'),
  /** Base of the links sent by email. Defaults to the first origin of WEB_ORIGIN. */
  APP_URL: optional(z.url()),
  // Cloudflare R2 (SPEC §5.1.1). Optional in development and CI.
  R2_ACCOUNT_ID: optional(z.string()),
  R2_ENDPOINT: optional(z.url()),
  R2_BUCKET: optional(z.string()),
  // One path segment. A trailing slash (the convention of the other portfolio projects,
  // e.g. "soporte/") is accepted and removed, since buildKey() adds the separators itself.
  R2_PREFIX: z.preprocess(
    (v) => (typeof v === 'string' ? v.trim().replace(/\/+$/, '') || undefined : v),
    z
      .string()
      .regex(/^[a-z0-9-]+$/, 'R2_PREFIX es un solo segmento (ej. soporte o soporte/)')
      .default('soporte'),
  ),
  R2_ACCESS_KEY_ID: optional(z.string()),
  R2_SECRET_ACCESS_KEY: optional(z.string()),
  RESEND_API_KEY: optional(z.string()),
  MAIL_FROM: z.string().default('soporte@demo.mesadeayuda'),
  // Tickets by email (stage 7). Both are needed, plus RESEND_API_KEY; otherwise it stays off.
  RESEND_WEBHOOK_SECRET: optional(z.string()),
  INBOUND_EMAIL_ADDRESS: optional(z.string().trim().toLowerCase().pipe(z.email())),
  // Google Gemini (stage 7). Without a key there is no classification and no suggested replies.
  GEMINI_API_KEY: optional(z.string()),
  GEMINI_MODEL: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z
      .string()
      .regex(/^[a-z0-9.-]+$/i, 'GEMINI_MODEL es solo el nombre del modelo')
      .default('gemini-3.5-flash-lite'),
  ),
  /**
   * Public demo: simulates the activity of the seeded accounts and, every midnight in Argentina,
   * DELETES all the data and loads the demo again.
   */
  DEMO_MODE: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z
      .enum(['true', 'false'])
      .default('false')
      .transform((v) => v === 'true'),
  ),
  LOG_LEVEL: optional(z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])),
});

/** Only for development and tests: production must set its own secrets. */
const DEV_SECRET = 'dev-only-secret-do-not-use-in-production-0123456789';

const envWithDefaults = envSchema.transform((env, ctx) => {
  if (env.NODE_ENV === 'production') {
    for (const key of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET'] as const) {
      if (!env[key]) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: `${key} es obligatorio en producción`,
        });
      }
    }
  }
  return {
    ...env,
    JWT_ACCESS_SECRET: env.JWT_ACCESS_SECRET ?? `${DEV_SECRET}-access`,
    JWT_REFRESH_SECRET: env.JWT_REFRESH_SECRET ?? `${DEV_SECRET}-refresh`,
    APP_URL: (env.APP_URL ?? env.WEB_ORIGIN.split(',')[0]!.trim()).replace(/\/+$/, ''),
    LOG_LEVEL: env.LOG_LEVEL ?? (env.NODE_ENV === 'test' ? 'silent' : 'info'),
  };
});

export type Env = z.infer<typeof envWithDefaults>;

export function parseEnv(source: Record<string, unknown>): Env {
  const parsed = envWithDefaults.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Variables de entorno inválidas:\n${issues.join('\n')}`);
  }
  return parsed.data;
}

/** Version of the API package; works from src/ (tsx) and from dist/ (node). */
export function readAppVersion(): string {
  try {
    const file = path.resolve(__dirname, '../../package.json');
    return (JSON.parse(readFileSync(file, 'utf8')) as { version?: string }).version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}
