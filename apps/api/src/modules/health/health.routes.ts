import type { HealthResponse } from '@helpdesk/shared';
import { Router } from 'express';
import type { Cache } from '../../lib/cache';

export interface HealthDeps {
  /** Resolves true when the database answers. */
  checkDb: () => Promise<boolean>;
  cache: Cache;
  version: string;
}

/** `GET /health`: service, database and cache status (RNF-16). 503 only when the database is down. */
export function healthRoutes({ checkDb, cache, version }: HealthDeps): Router {
  const router = Router();
  router.get('/health', async (_req, res) => {
    const [dbUp, cacheStatus] = await Promise.all([checkDb().catch(() => false), cache.status()]);
    const response: HealthResponse = {
      status: dbUp ? 'ok' : 'degraded',
      db: dbUp ? 'up' : 'down',
      cache: cacheStatus,
      uptime: Math.round(process.uptime()),
      version,
      timestamp: new Date().toISOString(),
    };
    res.status(dbUp ? 200 : 503).json(response);
  });
  return router;
}
