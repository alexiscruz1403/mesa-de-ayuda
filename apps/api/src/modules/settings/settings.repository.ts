import type { Db } from '../../db/prisma';

export const DEFAULT_COMPANY_NAME = 'HelpDesk';

/** `settings.company_name` (RF-52), used in emails. Falls back to "HelpDesk". */
export async function getCompanyName(db: Db): Promise<string> {
  const row = await db.setting.findUnique({ where: { key: 'company_name' } });
  return typeof row?.value === 'string' && row.value.trim()
    ? row.value.trim()
    : DEFAULT_COMPANY_NAME;
}
