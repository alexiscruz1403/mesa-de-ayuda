import { z } from 'zod';
import { DEFAULT_AUTO_CLOSE_DAYS, DEFAULT_REOPEN_WINDOW_DAYS } from './tickets.js';

/** `GET /settings`: public configuration (SPEC §6 "Configuración y salud"). */
export const publicSettingsSchema = z.object({
  companyName: z.string(),
  /** False when R2 is not configured: the UI hides "Adjuntar". */
  attachmentsEnabled: z.boolean(),
  /** The chat widget accepts new conversations (stage 7). */
  widgetEnabled: z.boolean(),
  /** An AI key is configured in the server (stage 7). */
  aiAvailable: z.boolean(),
  /** The setting is on and there is a key: the composer shows «Sugerir respuesta». */
  aiSuggestionsEnabled: z.boolean(),
  /** Address that turns emails into tickets, or null when it is not configured. */
  inboundEmail: z.string().nullable(),
});
export type PublicSettings = z.infer<typeof publicSettingsSchema>;

export const DEFAULT_COMPANY_NAME = 'Mesa de ayuda';

const daysSchema = z
  .number({ error: 'Escribí una cantidad de días' })
  .int('Usá días enteros')
  .min(0, 'No puede ser negativo')
  .max(90, 'Usá como máximo 90 días');

const generalFields = z.object({
  companyName: z
    .string()
    .trim()
    .min(2, 'Usá al menos 2 caracteres')
    .max(100, 'Usá como máximo 100 caracteres'),
  /** Resolved tickets close by themselves after these days; 0 turns it off (RF-17). */
  autoCloseDays: daysSchema,
  /** Days the customer can reopen a resolved ticket (RF-16). */
  reopenWindowDays: daysSchema,
  /** An urgent ticket that breaches its SLA moves to another agent of its team (RF-42). */
  autoEscalateUrgent: z.boolean(),
  /** Visitors can open new conversations from the chat widget (stage 7). */
  widgetEnabled: z.boolean(),
  /** New tickets get their category and priority from the AI, before the rules (stage 7). */
  aiClassification: z.boolean(),
  /** Staff can ask the AI for a draft reply (stage 7). */
  aiSuggestions: z.boolean(),
});

/** A closed ticket cannot be reopened: the window cannot outlast the auto-close. */
const windowFits = (value: { autoCloseDays?: number; reopenWindowDays?: number }) =>
  value.autoCloseDays === undefined ||
  value.reopenWindowDays === undefined ||
  value.autoCloseDays === 0 ||
  value.reopenWindowDays <= value.autoCloseDays;
const windowIssue = {
  message: 'No puede superar los días de auto-cierre: un ticket cerrado ya no se reabre',
  path: ['reopenWindowDays'],
};

/** `GET /settings/general` (admin). */
export const generalSettingsSchema = generalFields.refine(windowFits, windowIssue);
export type GeneralSettings = z.infer<typeof generalSettingsSchema>;

/** `PATCH /settings` (admin): any subset; the result is checked as a whole by the API. */
export const updateGeneralSettingsSchema = generalFields
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Enviá al menos un campo')
  .refine(windowFits, windowIssue);
export type UpdateGeneralSettingsInput = z.infer<typeof updateGeneralSettingsSchema>;

export const defaultGeneralSettings: GeneralSettings = {
  companyName: DEFAULT_COMPANY_NAME,
  autoCloseDays: DEFAULT_AUTO_CLOSE_DAYS,
  reopenWindowDays: DEFAULT_REOPEN_WINDOW_DAYS,
  autoEscalateUrgent: true,
  widgetEnabled: true,
  aiClassification: true,
  aiSuggestions: true,
};

/** Keys of the `settings` table for each field. */
export const settingKeys = {
  companyName: 'company_name',
  autoCloseDays: 'auto_close_days',
  reopenWindowDays: 'reopen_window_days',
  autoEscalateUrgent: 'auto_escalate_urgent',
  widgetEnabled: 'widget_enabled',
  aiClassification: 'ai_classification',
  aiSuggestions: 'ai_suggestions',
} as const satisfies Record<keyof GeneralSettings, string>;
