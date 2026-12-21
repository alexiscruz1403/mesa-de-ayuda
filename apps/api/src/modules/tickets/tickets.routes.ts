import {
  addTicketTagSchema,
  assignTicketSchema,
  changeStatusSchema,
  csatInputSchema,
  listTicketsQuerySchema,
  mergeTicketSchema,
  updateTicketSchema,
} from '@helpdesk/shared';
import { type RequestHandler, Router } from 'express';
import { z } from 'zod';
import { idParamsSchema, numberParamsSchema } from '../../lib/params';
import { authorize, staffOnly } from '../../middlewares/authorize';
import { validate } from '../../middlewares/validate';
import { TicketsController } from './tickets.controller';
import type { TicketsService } from './tickets.service';

const tagParamsSchema = numberParamsSchema.extend({ tagId: z.uuid('El id no es válido') });

/**
 * SPEC §6 "Tickets". Every route goes through the service scope (RNF-03): customers reach their
 * own tickets and agents the ones of their teams, whatever the URL says.
 */
export function ticketsRoutes(service: TicketsService, authenticate: RequestHandler): Router {
  const c = new TicketsController(service);
  const router = Router();
  router.use('/tickets', authenticate);
  const byNumber = validate({ params: numberParamsSchema });

  router.get('/tickets', validate({ query: listTicketsQuerySchema }), c.list);
  router.post('/tickets', authorize('tickets:create'), c.create);
  // Before /:number so "views" is not read as a ticket number.
  router.get('/tickets/views/counts', staffOnly, c.viewCounts);

  router.get('/tickets/:number', byNumber, c.get);
  router.patch(
    '/tickets/:number',
    staffOnly,
    authorize('tickets:update'),
    validate({ params: numberParamsSchema, body: updateTicketSchema }),
    c.update,
  );
  router.post(
    '/tickets/:number/status',
    validate({ params: numberParamsSchema, body: changeStatusSchema }),
    c.changeStatus,
  );
  router.post(
    '/tickets/:number/assign',
    staffOnly,
    authorize('tickets:assign'),
    validate({ params: numberParamsSchema, body: assignTicketSchema }),
    c.assign,
  );
  router.post(
    '/tickets/:number/tags',
    staffOnly,
    authorize('tickets:update'),
    validate({ params: numberParamsSchema, body: addTicketTagSchema }),
    c.addTag,
  );
  router.delete(
    '/tickets/:number/tags/:tagId',
    staffOnly,
    authorize('tickets:update'),
    validate({ params: tagParamsSchema }),
    c.removeTag,
  );
  router.post(
    '/tickets/:number/merge',
    staffOnly,
    authorize('tickets:merge'),
    validate({ params: numberParamsSchema, body: mergeTicketSchema }),
    c.merge,
  );
  router.post(
    '/tickets/:number/csat',
    validate({ params: numberParamsSchema, body: csatInputSchema }),
    c.rate,
  );
  router.get('/tickets/:number/activity', staffOnly, byNumber, c.activity);
  router.get('/tickets/:number/timeline', byNumber, c.timeline);

  router.get(
    '/customers/:id/tickets',
    authenticate,
    staffOnly,
    authorize('customers:read'),
    validate({ params: idParamsSchema }),
    c.customerTickets,
  );
  return router;
}
