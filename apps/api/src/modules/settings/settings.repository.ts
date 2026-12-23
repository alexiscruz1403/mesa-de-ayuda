import {
  type GeneralSettings,
  DEFAULT_COMPANY_NAME,
  defaultGeneralSettings,
  generalSettingsSchema,
  settingKeys,
} from '@helpdesk/shared';
import type { Db } from '../../db/prisma';
import type { Prisma } from '../../generated/prisma/client';

export { DEFAULT_COMPANY_NAME };

type Client = Db | Prisma.TransactionClient;
type Key = keyof GeneralSettings;

const keys = Object.keys(settingKeys) as Key[];

/** Each stored value only counts when it has the right shape; anything else is the default. */
function valid<K extends Key>(key: K, value: unknown): value is GeneralSettings[K] {
  const field = generalSettingsSchema.shape[key];
  return field.safeParse(value).success;
}

/** The whole configuration (RF-52), with defaults for the keys that were never saved. */
export async function getGeneralSettings(db: Client): Promise<GeneralSettings> {
  const rows = await db.setting.findMany({
    where: { key: { in: keys.map((key) => settingKeys[key]) } },
  });
  const byKey = new Map(rows.map((row) => [row.key, row.value]));
  const settings = { ...defaultGeneralSettings };
  for (const key of keys) {
    const value = byKey.get(settingKeys[key]);
    if (valid(key, value)) (settings as Record<Key, unknown>)[key] = value;
  }
  return settings;
}

/** Upserts the given fields. */
export async function saveGeneralSettings(db: Db, input: Partial<GeneralSettings>): Promise<void> {
  await db.$transaction(
    (Object.entries(input) as [Key, unknown][])
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) =>
        db.setting.upsert({
          where: { key: settingKeys[key] },
          create: { key: settingKeys[key], value: value as Prisma.InputJsonValue },
          update: { value: value as Prisma.InputJsonValue },
        }),
      ),
  );
}

/** `settings.company_name` (RF-52), used in emails. Falls back to "Mesa de ayuda". */
export async function getCompanyName(db: Db): Promise<string> {
  return (await getGeneralSettings(db)).companyName.trim() || DEFAULT_COMPANY_NAME;
}
