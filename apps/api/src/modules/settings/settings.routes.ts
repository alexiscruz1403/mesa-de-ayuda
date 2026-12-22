import {
  type GeneralSettings,
  type PublicSettings,
  type UpdateGeneralSettingsInput,
  generalSettingsSchema,
  updateGeneralSettingsSchema,
} from '@helpdesk/shared';
import { type Request, type RequestHandler, Router } from 'express';
import type { Db } from '../../db/prisma';
import { type Cache, wantsFresh } from '../../lib/cache';
import { BadRequestError } from '../../lib/errors';
import { authorize } from '../../middlewares/authorize';
import { validate } from '../../middlewares/validate';
import {
  DEFAULT_COMPANY_NAME,
  getGeneralSettings,
  saveGeneralSettings,
} from './settings.repository';

/**
 * `GET /settings`: public configuration. `GET /settings/general` and `PATCH /settings`: the
 * company configuration, admin only (SPEC §6 "Configuración y salud", RF-52).
 */
export function settingsRoutes(deps: {
  db: Db;
  cache: Cache;
  attachmentsEnabled: boolean;
  aiAvailable: boolean;
  inboundEmail: string | null;
  authenticate: RequestHandler;
}): Router {
  const router = Router();
  const read = (req: Request) =>
    deps.cache.wrap('settings', 'general', () => getGeneralSettings(deps.db), {
      fresh: wantsFresh(req),
    });

  router.get('/settings', async (req, res) => {
    const settings = await read(req);
    const body: PublicSettings = {
      companyName: settings.companyName.trim() || DEFAULT_COMPANY_NAME,
      attachmentsEnabled: deps.attachmentsEnabled,
      widgetEnabled: settings.widgetEnabled,
      aiAvailable: deps.aiAvailable,
      aiSuggestionsEnabled: deps.aiAvailable && settings.aiSuggestions,
      inboundEmail: deps.inboundEmail,
    };
    res.json(body);
  });

  const admin = [deps.authenticate, authorize('settings:manage')];
  router.get('/settings/general', ...admin, async (req, res) => {
    const body: GeneralSettings = await read(req);
    res.json(body);
  });
  router.patch(
    '/settings',
    ...admin,
    validate({ body: updateGeneralSettingsSchema }),
    async (req, res) => {
      const input = req.body as UpdateGeneralSettingsInput;
      // The patch is checked against what is already saved (the window vs. the auto-close).
      const merged = generalSettingsSchema.safeParse({
        ...(await getGeneralSettings(deps.db)),
        ...input,
      });
      if (!merged.success) {
        const issue = merged.error.issues[0]!;
        throw new BadRequestError(issue.message, [
          { path: issue.path.join('.'), message: issue.message },
        ]);
      }
      await saveGeneralSettings(deps.db, input);
      await deps.cache.invalidate('settings');
      res.json(merged.data);
    },
  );
  return router;
}
