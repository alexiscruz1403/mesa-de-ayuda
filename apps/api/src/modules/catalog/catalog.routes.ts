import {
  type CreateCategoryInput,
  type CreateTagInput,
  type UpdateCategoryInput,
  type UpdateTagInput,
  createCategorySchema,
  createTagSchema,
  updateCategorySchema,
  updateTagSchema,
} from '@helpdesk/shared';
import { type RequestHandler, Router } from 'express';
import { wantsFresh } from '../../lib/cache';
import { idParamsSchema } from '../../lib/params';
import { requireAuth } from '../../middlewares/authenticate';
import { authorize, staffOnly } from '../../middlewares/authorize';
import { validate } from '../../middlewares/validate';
import type { CatalogService } from './catalog.service';

type IdParams = { id: string };

/** SPEC §6 "Catálogos": categories (read: everyone; write: admin) and tags (staff; write: admin, supervisor). */
export function catalogRoutes(service: CatalogService, authenticate: RequestHandler): Router {
  const router = Router();
  const byId = validate({ params: idParamsSchema });

  router.get('/categories', authenticate, (async (req, res) => {
    res.json(await service.listCategories(requireAuth(req), wantsFresh(req)));
  }) as RequestHandler);
  router.post(
    '/categories',
    authenticate,
    authorize('categories:manage'),
    validate({ body: createCategorySchema }),
    async (req, res) => {
      res.status(201).json(await service.createCategory(req.body as CreateCategoryInput));
    },
  );
  router.patch(
    '/categories/:id',
    authenticate,
    authorize('categories:manage'),
    validate({ params: idParamsSchema, body: updateCategorySchema }),
    async (req, res) => {
      const { id } = req.params as IdParams;
      res.json(await service.updateCategory(id, req.body as UpdateCategoryInput));
    },
  );
  router.delete(
    '/categories/:id',
    authenticate,
    authorize('categories:manage'),
    byId,
    async (req, res) => {
      await service.deleteCategory((req.params as IdParams).id);
      res.status(204).end();
    },
  );

  router.use('/tags', authenticate, staffOnly);
  router.get('/tags', async (req, res) => {
    res.json(await service.listTags(wantsFresh(req)));
  });
  router.post(
    '/tags',
    authorize('catalog:manage'),
    validate({ body: createTagSchema }),
    async (req, res) => {
      res.status(201).json(await service.createTag(req.body as CreateTagInput));
    },
  );
  router.patch(
    '/tags/:id',
    authorize('catalog:manage'),
    validate({ params: idParamsSchema, body: updateTagSchema }),
    async (req, res) => {
      const { id } = req.params as IdParams;
      res.json(await service.updateTag(id, req.body as UpdateTagInput));
    },
  );
  router.delete('/tags/:id', authorize('catalog:manage'), byId, async (req, res) => {
    await service.deleteTag((req.params as IdParams).id);
    res.status(204).end();
  });
  return router;
}
