import { type RequestHandler, Router } from 'express';
import { numberParamsSchema } from '../../lib/params';
import { requireAuth } from '../../middlewares/authenticate';
import { staffOnly } from '../../middlewares/authorize';
import { validate } from '../../middlewares/validate';
import type { AiService } from './ai.service';

/** Suggested replies (stage 7), within the agent's ticket scope. */
export function aiRoutes(
  service: AiService,
  authenticate: RequestHandler,
  limit: RequestHandler,
): Router {
  const router = Router();
  router.post(
    '/tickets/:number/suggest-reply',
    authenticate,
    staffOnly,
    validate({ params: numberParamsSchema }),
    limit,
    async (req, res) => {
      const { number } = req.params as unknown as { number: number };
      res.json(await service.suggestReply(requireAuth(req), number));
    },
  );
  return router;
}
