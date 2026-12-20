import {
  addTeamMemberSchema,
  createDepartmentSchema,
  createTeamSchema,
  listTeamsQuerySchema,
  updateDepartmentSchema,
  updateTeamSchema,
} from '@helpdesk/shared';
import { type RequestHandler, Router } from 'express';
import { z } from 'zod';
import { idParamsSchema } from '../../lib/params';
import { authorize, staffOnly } from '../../middlewares/authorize';
import { validate } from '../../middlewares/validate';
import { OrganizationController } from './organization.controller';
import type { OrganizationService } from './organization.service';

const memberParamsSchema = idParamsSchema.extend({ userId: z.uuid('El id no es válido') });

export function organizationRoutes(
  service: OrganizationService,
  authenticate: RequestHandler,
): Router {
  const c = new OrganizationController(service);
  const router = Router();
  router.use(['/departments', '/teams'], authenticate, staffOnly);

  router.get('/departments', authorize('departments:read'), c.listDepartments);
  router.post(
    '/departments',
    authorize('departments:manage'),
    validate({ body: createDepartmentSchema }),
    c.createDepartment,
  );
  router.patch(
    '/departments/:id',
    authorize('departments:manage'),
    validate({ params: idParamsSchema, body: updateDepartmentSchema }),
    c.updateDepartment,
  );
  router.delete(
    '/departments/:id',
    authorize('departments:manage'),
    validate({ params: idParamsSchema }),
    c.deleteDepartment,
  );

  router.get(
    '/teams',
    authorize('teams:read'),
    validate({ query: listTeamsQuerySchema }),
    c.listTeams,
  );
  router.post(
    '/teams',
    authorize('teams:create'),
    validate({ body: createTeamSchema }),
    c.createTeam,
  );
  router.get(
    '/teams/:id',
    authorize('teams:read'),
    validate({ params: idParamsSchema }),
    c.getTeam,
  );
  router.patch(
    '/teams/:id',
    authorize('teams:update'),
    validate({ params: idParamsSchema, body: updateTeamSchema }),
    c.updateTeam,
  );
  router.delete(
    '/teams/:id',
    authorize('teams:update'),
    validate({ params: idParamsSchema }),
    c.deleteTeam,
  );
  router.post(
    '/teams/:id/members',
    authorize('teams:members:manage'),
    validate({ params: idParamsSchema, body: addTeamMemberSchema }),
    c.addMember,
  );
  router.delete(
    '/teams/:id/members/:userId',
    authorize('teams:members:manage'),
    validate({ params: memberParamsSchema }),
    c.removeMember,
  );
  return router;
}
