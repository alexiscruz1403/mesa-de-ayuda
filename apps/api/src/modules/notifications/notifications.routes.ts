import { listNotificationsQuerySchema } from '@helpdesk/shared';
import { type RequestHandler, Router } from 'express';
import { idParamsSchema } from '../../lib/params';
import { requireAuth } from '../../middlewares/authenticate';
import { authorize, staffOnly } from '../../middlewares/authorize';
import { validate } from '../../middlewares/validate';
import type { NotificationsService } from './notifications.service';

/** SPEC §6 "Notificaciones": staff only, each person reaches their own. */
export function notificationsRoutes(
  service: NotificationsService,
  authenticate: RequestHandler,
): Router {
  const router = Router();
  router.use('/notifications', authenticate, staffOnly, authorize('notifications:read'));

  router.get(
    '/notifications',
    validate({ query: listNotificationsQuerySchema }),
    async (req, res) => {
      res.json(await service.list(requireAuth(req), req.query as never));
    },
  );
  router.get('/notifications/unread-count', async (req, res) => {
    res.json(await service.unreadCount(requireAuth(req)));
  });
  // Before /:id/read so "read-all" is not taken as an id.
  router.post('/notifications/read-all', async (req, res) => {
    res.json(await service.markAllRead(requireAuth(req)));
  });
  router.post('/notifications/:id/read', validate({ params: idParamsSchema }), async (req, res) => {
    res.json(await service.markRead(requireAuth(req), req.params.id as string));
  });
  return router;
}
