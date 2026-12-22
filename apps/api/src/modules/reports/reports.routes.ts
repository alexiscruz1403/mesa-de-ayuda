import { type ReportQuery, reportQuerySchema } from '@helpdesk/shared';
import { type RequestHandler, Router } from 'express';
import { wantsFresh } from '../../lib/cache';
import { requireAuth } from '../../middlewares/authenticate';
import { authorize, staffOnly } from '../../middlewares/authorize';
import { validate } from '../../middlewares/validate';
import type { ReportsService } from './reports.service';

/**
 * SPEC §6 "Reportes": the overview is for every staff member (agents get their own numbers); the
 * series, the agent ranking and the SLA breakdown are for supervisors and admins.
 */
export function reportsRoutes(service: ReportsService, authenticate: RequestHandler): Router {
  const router = Router();
  const query = validate({ query: reportQuerySchema });
  const zone = (req: Parameters<RequestHandler>[0]) =>
    service.withKnownZone(req.query as unknown as ReportQuery);
  const global = authorize('reports:read', 'reports:read:any');

  router.use('/reports', authenticate, staffOnly, authorize('reports:read'));

  router.get('/reports/overview', query, async (req, res) => {
    res.json(await service.overview(requireAuth(req), await zone(req), wantsFresh(req)));
  });
  router.get('/reports/tickets-over-time', global, query, async (req, res) => {
    res.json(await service.ticketsOverTime(await zone(req), wantsFresh(req)));
  });
  router.get('/reports/agents', global, query, async (req, res) => {
    res.json(await service.agents(await zone(req), wantsFresh(req)));
  });
  router.get('/reports/sla', global, query, async (req, res) => {
    res.json(await service.sla(await zone(req), wantsFresh(req)));
  });
  router.get('/reports/export.csv', authorize('reports:export'), query, async (req, res) => {
    const q = await zone(req);
    res
      .type('text/csv; charset=utf-8')
      .attachment(`tickets_${q.from}_${q.to}.csv`)
      .send(await service.exportCsv(q));
  });

  return router;
}
