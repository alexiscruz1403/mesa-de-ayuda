import {
  type CreateCannedResponseInput,
  type UpdateCannedResponseInput,
  createCannedResponseSchema,
  updateCannedResponseSchema,
} from '@helpdesk/shared';
import { type RequestHandler, Router } from 'express';
import { wantsFresh } from '../../lib/cache';
import { idParamsSchema } from '../../lib/params';
import { requireAuth } from '../../middlewares/authenticate';
import { authorize, staffOnly } from '../../middlewares/authorize';
import { validate } from '../../middlewares/validate';
import type { CannedService } from './canned.service';

type IdParams = { id: string };

/** SPEC §6 "Catálogos": `/canned-responses[/:id]` for staff (shared ones: admin, supervisor). */
export function cannedRoutes(service: CannedService, authenticate: RequestHandler): Router {
  const router = Router();
  router.use('/canned-responses', authenticate, staffOnly, authorize('canned:manage'));

  router.get('/canned-responses', async (req, res) => {
    res.json(await service.list(requireAuth(req), wantsFresh(req)));
  });
  router.post(
    '/canned-responses',
    validate({ body: createCannedResponseSchema }),
    async (req, res) => {
      const input = req.body as CreateCannedResponseInput;
      res.status(201).json(await service.create(requireAuth(req), input));
    },
  );
  router.patch(
    '/canned-responses/:id',
    validate({ params: idParamsSchema, body: updateCannedResponseSchema }),
    async (req, res) => {
      const { id } = req.params as IdParams;
      const input = req.body as UpdateCannedResponseInput;
      res.json(await service.update(requireAuth(req), id, input));
    },
  );
  router.delete('/canned-responses/:id', validate({ params: idParamsSchema }), async (req, res) => {
    await service.remove(requireAuth(req), (req.params as IdParams).id);
    res.status(204).end();
  });
  return router;
}
