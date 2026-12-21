import {
  type CreateSlaPolicyInput,
  type SaveBusinessHoursInput,
  type UpdateSlaPolicyInput,
  createSlaPolicySchema,
  saveBusinessHoursSchema,
  updateSlaPolicySchema,
} from '@helpdesk/shared';
import { type RequestHandler, Router } from 'express';
import { idParamsSchema } from '../../lib/params';
import { authorize, staffOnly } from '../../middlewares/authorize';
import { validate } from '../../middlewares/validate';
import type { SlaService } from './sla.service';

type IdParams = { id: string };

/** SPEC §6 "SLA y horario laboral": staff read policies; admins and supervisors manage them. */
export function slaRoutes(service: SlaService, authenticate: RequestHandler): Router {
  const router = Router();
  const manage = authorize('sla:manage');
  const byId = validate({ params: idParamsSchema });

  router.use(['/sla-policies', '/business-hours'], authenticate, staffOnly);

  router.get('/sla-policies', async (_req, res) => {
    res.json(await service.listPolicies());
  });
  router.post(
    '/sla-policies',
    manage,
    validate({ body: createSlaPolicySchema }),
    async (req, res) => {
      res.status(201).json(await service.createPolicy(req.body as CreateSlaPolicyInput));
    },
  );
  router.patch(
    '/sla-policies/:id',
    manage,
    validate({ params: idParamsSchema, body: updateSlaPolicySchema }),
    async (req, res) => {
      const { id } = req.params as IdParams;
      res.json(await service.updatePolicy(id, req.body as UpdateSlaPolicyInput));
    },
  );
  router.delete('/sla-policies/:id', manage, byId, async (req, res) => {
    await service.deletePolicy((req.params as IdParams).id);
    res.status(204).end();
  });

  router.get('/business-hours', manage, async (_req, res) => {
    res.json(await service.listBusinessHours());
  });
  router.post(
    '/business-hours',
    manage,
    validate({ body: saveBusinessHoursSchema }),
    async (req, res) => {
      res.status(201).json(await service.createBusinessHours(req.body as SaveBusinessHoursInput));
    },
  );
  router.put(
    '/business-hours/:id',
    manage,
    validate({ params: idParamsSchema, body: saveBusinessHoursSchema }),
    async (req, res) => {
      const { id } = req.params as IdParams;
      res.json(await service.replaceBusinessHours(id, req.body as SaveBusinessHoursInput));
    },
  );
  router.delete('/business-hours/:id', manage, byId, async (req, res) => {
    await service.deleteBusinessHours((req.params as IdParams).id);
    res.status(204).end();
  });
  return router;
}
