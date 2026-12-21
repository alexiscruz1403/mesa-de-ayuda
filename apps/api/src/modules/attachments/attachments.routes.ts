import { presignAttachmentSchema } from '@helpdesk/shared';
import { type RequestHandler, Router } from 'express';
import { z } from 'zod';
import { idParamsSchema, numberParamsSchema } from '../../lib/params';
import { requireAuth } from '../../middlewares/authenticate';
import { validate } from '../../middlewares/validate';
import type { AttachmentsService } from './attachments.service';

const downloadQuerySchema = z.object({
  inline: z
    .enum(['1', '0', 'true', 'false'])
    .transform((v) => v === '1' || v === 'true')
    .optional(),
});

/** SPEC §6 "Adjuntos". `uploadLimit` throttles presigning per IP (RNF-04). */
export function attachmentsRoutes(
  service: AttachmentsService,
  authenticate: RequestHandler,
  uploadLimit: RequestHandler,
): Router {
  const router = Router();

  router.post(
    '/tickets/:number/attachments/presign',
    authenticate,
    uploadLimit,
    validate({ params: numberParamsSchema, body: presignAttachmentSchema }),
    async (req, res) => {
      const { number } = req.params as unknown as { number: number };
      res.status(201).json(await service.presign(requireAuth(req), number, req.body));
    },
  );
  router.post(
    '/attachments/:id/complete',
    authenticate,
    validate({ params: idParamsSchema }),
    async (req, res) => {
      res.json(await service.complete(requireAuth(req), req.params.id as string));
    },
  );
  router.get(
    '/attachments/:id/download',
    authenticate,
    validate({ params: idParamsSchema, query: downloadQuerySchema }),
    async (req, res) => {
      const { inline } = req.query as unknown as z.infer<typeof downloadQuerySchema>;
      res.json(await service.download(requireAuth(req), req.params.id as string, !!inline));
    },
  );
  router.delete(
    '/attachments/:id',
    authenticate,
    validate({ params: idParamsSchema }),
    async (req, res) => {
      await service.remove(requireAuth(req), req.params.id as string);
      res.status(204).end();
    },
  );
  return router;
}
