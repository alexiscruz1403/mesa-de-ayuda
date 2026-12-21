import {
  type CreateAssignmentRuleInput,
  type ReorderRulesInput,
  type TestRulesInput,
  type UpdateAssignmentRuleInput,
  createAssignmentRuleSchema,
  reorderRulesSchema,
  testRulesSchema,
  updateAssignmentRuleSchema,
} from '@helpdesk/shared';
import { type RequestHandler, Router } from 'express';
import { idParamsSchema } from '../../lib/params';
import { authorize } from '../../middlewares/authorize';
import { validate } from '../../middlewares/validate';
import type { AutomationService } from './automation.service';

type IdParams = { id: string };

/** SPEC §6 "Automatización": admins and supervisors. */
export function automationRoutes(service: AutomationService, authenticate: RequestHandler): Router {
  const router = Router();
  router.use('/assignment-rules', authenticate, authorize('rules:manage'));

  router.get('/assignment-rules', async (_req, res) => {
    res.json(await service.list());
  });
  router.post(
    '/assignment-rules',
    validate({ body: createAssignmentRuleSchema }),
    async (req, res) => {
      res.status(201).json(await service.create(req.body as CreateAssignmentRuleInput));
    },
  );
  // Before `/:id`, so «order» and «test» are not read as ids.
  router.put(
    '/assignment-rules/order',
    validate({ body: reorderRulesSchema }),
    async (req, res) => {
      res.json(await service.reorder((req.body as ReorderRulesInput).ids));
    },
  );
  router.post('/assignment-rules/test', validate({ body: testRulesSchema }), async (req, res) => {
    res.json(await service.test(req.body as TestRulesInput));
  });
  router.patch(
    '/assignment-rules/:id',
    validate({ params: idParamsSchema, body: updateAssignmentRuleSchema }),
    async (req, res) => {
      const { id } = req.params as IdParams;
      res.json(await service.update(id, req.body as UpdateAssignmentRuleInput));
    },
  );
  router.delete('/assignment-rules/:id', validate({ params: idParamsSchema }), async (req, res) => {
    await service.remove((req.params as IdParams).id);
    res.status(204).end();
  });
  return router;
}
