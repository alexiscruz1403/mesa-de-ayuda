import {
  type CreateWidgetSessionInput,
  type SendWidgetMessageInput,
  createWidgetSessionSchema,
  sendWidgetMessageSchema,
} from '@helpdesk/shared';
import { type RequestHandler, Router } from 'express';
import { validate } from '../../middlewares/validate';
import type { WidgetService } from './widget.service';

/** Chat widget (stage 7). Its bearer token is not a session: see `signWidgetToken`. */
export function widgetRoutes(
  service: WidgetService,
  limits: { sessions: RequestHandler; messages: RequestHandler },
): Router {
  const router = Router();
  router.post(
    '/widget/sessions',
    limits.sessions,
    validate({ body: createWidgetSessionSchema }),
    async (req, res) => {
      res.status(201).json(await service.start(req.body as CreateWidgetSessionInput));
    },
  );
  router.get('/widget/messages', async (req, res) => {
    res.json(await service.conversation(service.verify(req.headers.authorization)));
  });
  router.post(
    '/widget/messages',
    limits.messages,
    validate({ body: sendWidgetMessageSchema }),
    async (req, res) => {
      const token = service.verify(req.headers.authorization);
      const { body } = req.body as SendWidgetMessageInput;
      res.status(201).json(await service.send(token, body));
    },
  );
  return router;
}
