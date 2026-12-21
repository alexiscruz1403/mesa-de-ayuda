import {
  type GeneralSettings,
  type PublicSettings,
  type UpdateGeneralSettingsInput,
  generalSettingsSchema,
  updateGeneralSettingsSchema,
} from '@helpdesk/shared';
import { type RequestHandler, Router } from 'express';
import type { Db } from '../../db/prisma';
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
  attachmentsEnabled: boolean;
  aiAvailable: boolean;
  inboundEmail: string | null;
  authenticate: RequestHandler;
}): Router {
  const router = Router();
  router.get('/settings', async (_req, res) => {
    const settings = await getGeneralSettings(deps.db);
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
  router.get('/settings/general', ...admin, async (_req, res) => {
    const body: GeneralSettings = await getGeneralSettings(deps.db);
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
      res.json(merged.data);
    },
  );
  return router;
}
