import type { PublicSettings } from '@helpdesk/shared';
import { Router } from 'express';
import type { Db } from '../../db/prisma';
import { getCompanyName } from './settings.repository';

/** `GET /settings`: public configuration (SPEC §6). Editing arrives with the admin screens. */
export function settingsRoutes(deps: { db: Db; attachmentsEnabled: boolean }): Router {
  const router = Router();
  router.get('/settings', async (_req, res) => {
    const body: PublicSettings = {
      companyName: await getCompanyName(deps.db),
      attachmentsEnabled: deps.attachmentsEnabled,
    };
    res.json(body);
  });
  return router;
}
