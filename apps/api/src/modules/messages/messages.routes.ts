import {
  editMessageSchema,
  listMessagesQuerySchema,
  markReadSchema,
  sendMessageSchema,
} from '@helpdesk/shared';
import { type RequestHandler, Router } from 'express';
import { idParamsSchema, numberParamsSchema } from '../../lib/params';
import { validate } from '../../middlewares/validate';
import { MessagesController } from './messages.controller';
import type { MessagesService } from './messages.service';

/** SPEC §6 "Mensajes". Access goes through the ticket scope (RNF-03) inside the service. */
export function messagesRoutes(service: MessagesService, authenticate: RequestHandler): Router {
  const c = new MessagesController(service);
  const router = Router();

  router.get(
    '/tickets/:number/messages',
    authenticate,
    validate({ params: numberParamsSchema, query: listMessagesQuerySchema }),
    c.list,
  );
  router.post(
    '/tickets/:number/messages',
    authenticate,
    validate({ params: numberParamsSchema, body: sendMessageSchema }),
    c.send,
  );
  router.post(
    '/tickets/:number/read',
    authenticate,
    validate({ params: numberParamsSchema, body: markReadSchema }),
    c.markRead,
  );
  router.get(
    '/tickets/:number/reads',
    authenticate,
    validate({ params: numberParamsSchema }),
    c.reads,
  );
  router.patch(
    '/messages/:id',
    authenticate,
    validate({ params: idParamsSchema, body: editMessageSchema }),
    c.edit,
  );
  return router;
}
