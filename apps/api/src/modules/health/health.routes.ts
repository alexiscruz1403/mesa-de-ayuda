import type { HealthResponse } from '@helpdesk/shared';
import { Router } from 'express';

export interface HealthDeps {
  /** Resolves true when the database answers. */
  checkDb: () => Promise<boolean>;
  version: string;
}

/** `GET /health`: service and database status (RNF-16). 503 when the database is down. */
export function healthRoutes({ checkDb, version }: HealthDeps): Router {
  const router = Router();
  router.get('/health', async (_req, res) => {
    const dbUp = await checkDb().catch(() => false);
    const response: HealthResponse = {
      status: dbUp ? 'ok' : 'degraded',
      db: dbUp ? 'up' : 'down',
      uptime: Math.round(process.uptime()),
      version,
      timestamp: new Date().toISOString(),
    };
    res.status(dbUp ? 200 : 503).json(response);
  });
  return router;
}
