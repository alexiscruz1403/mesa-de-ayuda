import { describe, expect, it } from 'vitest';
import { generalSettingsSchema, updateGeneralSettingsSchema } from './settings.js';

const base = {
  companyName: 'Acme',
  autoCloseDays: 7,
  reopenWindowDays: 7,
  autoEscalateUrgent: true,
  widgetEnabled: true,
  aiClassification: true,
  aiSuggestions: true,
};

describe('general settings', () => {
  it('keeps the reopen window within the auto-close days', () => {
    expect(generalSettingsSchema.safeParse(base).success).toBe(true);
    expect(generalSettingsSchema.safeParse({ ...base, reopenWindowDays: 8 }).success).toBe(false);
  });

  it('lets any window through when auto-close is off', () => {
    const off = { ...base, autoCloseDays: 0, reopenWindowDays: 30 };
    expect(generalSettingsSchema.safeParse(off).success).toBe(true);
  });

  it('accepts partial updates and refuses an empty one', () => {
    expect(updateGeneralSettingsSchema.safeParse({ autoCloseDays: 3 }).success).toBe(true);
    expect(updateGeneralSettingsSchema.safeParse({}).success).toBe(false);
  });
});
