import {
  createUserSchema,
  listUsersQuerySchema,
  updatePresenceSchema,
  updateUserSchema,
} from '@helpdesk/shared';
import { type RequestHandler, Router } from 'express';
import { idParamsSchema } from '../../lib/params';
import { authorize, staffOnly } from '../../middlewares/authorize';
import { validate } from '../../middlewares/validate';
import { UsersController } from './users.controller';
import type { UsersService } from './users.service';

export function usersRoutes(service: UsersService, authenticate: RequestHandler): Router {
  const c = new UsersController(service);
  const router = Router();
  router.use('/users', authenticate, staffOnly);

  // Before /users/:id so "me" is not taken as an id.
  router.get('/users/me', c.me);
  router.patch(
    '/users/me/presence',
    authorize('presence:update'),
    validate({ body: updatePresenceSchema }),
    c.setPresence,
  );
  router.get('/users', authorize('users:read'), validate({ query: listUsersQuerySchema }), c.list);
  router.post('/users', authorize('users:manage'), validate({ body: createUserSchema }), c.create);
  router.get('/users/:id', authorize('users:read'), validate({ params: idParamsSchema }), c.get);
  router.patch(
    '/users/:id',
    authorize('users:manage'),
    validate({ params: idParamsSchema, body: updateUserSchema }),
    c.update,
  );
  router.delete(
    '/users/:id',
    authorize('users:manage'),
    validate({ params: idParamsSchema }),
    c.deactivate,
  );
  return router;
}
