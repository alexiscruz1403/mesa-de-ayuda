import { z } from 'zod';
import { ticketPrioritySchema } from './enums.js';

/** Working calendar and SLA policies (RF-32, RF-33, SPEC §4.3 and §5.5). */

export const MINUTES_PER_DAY = 1440;

/** 0 = Sunday … 6 = Saturday, like `Date.getDay()`. */
export const weekDays = [0, 1, 2, 3, 4, 5, 6] as const;

const nameSchema = z
  .string()
  .trim()
  .min(2, 'Usá al menos 2 caracteres')
  .max(100, 'Usá como máximo 100 caracteres');

/** An IANA time zone the runtime knows (`America/Argentina/Buenos_Aires`). */
export function isValidTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

// ─── Business hours ───────────────────────────────────────────────────────────

/** A slot is local time of the calendar's zone, in minutes from midnight; `endMinute` excluded. */
export const businessHourSlotSchema = z
  .object({
    dayOfWeek: z.number().int().min(0).max(6),
    startMinute: z
      .number()
      .int()
      .min(0)
      .max(MINUTES_PER_DAY - 1),
    endMinute: z.number().int().min(1).max(MINUTES_PER_DAY),
  })
  .refine((slot) => slot.startMinute < slot.endMinute, {
    message: 'La franja tiene que terminar después de empezar',
    path: ['endMinute'],
  });
export type BusinessHourSlot = z.infer<typeof businessHourSlotSchema>;

/** A day off in the calendar's zone (stage 6): the SLA clock does not run on it. */
export const holidaySchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Usá el formato AAAA-MM-DD')
    .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)), 'Fecha inválida'),
  name: z
    .string()
    .trim()
    .min(2, 'Usá al menos 2 caracteres')
    .max(100, 'Usá como máximo 100 caracteres'),
});
export type Holiday = z.infer<typeof holidaySchema>;

export const businessHoursSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  timezone: z.string(),
  slots: z.array(businessHourSlotSchema),
  /** Ordered by date. */
  holidays: z.array(holidaySchema),
  /** Policies that use this calendar: it cannot be deleted while > 0. */
  policyCount: z.number().int(),
});
export type BusinessHours = z.infer<typeof businessHoursSchema>;

/** Slots of the same day must not overlap. Returns the index of the first bad slot, or -1. */
export function findOverlappingSlot(slots: readonly BusinessHourSlot[]): number {
  const sorted = slots
    .map((slot, index) => ({ ...slot, index }))
    .sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.startMinute - b.startMinute);
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1]!;
    const cur = sorted[i]!;
    if (prev.dayOfWeek === cur.dayOfWeek && cur.startMinute < prev.endMinute) return cur.index;
  }
  return -1;
}

/** `POST /business-hours` and `PUT /business-hours/:id` (the PUT replaces everything). */
export const saveBusinessHoursSchema = z
  .object({
    name: nameSchema,
    timezone: z
      .string()
      .trim()
      .refine(
        isValidTimeZone,
        'Elegí una zona horaria válida (ej. America/Argentina/Buenos_Aires)',
      ),
    slots: z.array(businessHourSlotSchema).min(1, 'Agregá al menos una franja').max(28),
    holidays: z.array(holidaySchema).max(60, 'Usá como máximo 60 feriados').default([]),
  })
  .superRefine((value, ctx) => {
    const seen = new Set<string>();
    value.holidays.forEach((holiday, index) => {
      if (seen.has(holiday.date)) {
        ctx.addIssue({
          code: 'custom',
          path: ['holidays', index, 'date'],
          message: 'Esa fecha ya está en la lista',
        });
      }
      seen.add(holiday.date);
    });
    const bad = findOverlappingSlot(value.slots);
    if (bad >= 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['slots', bad],
        message: 'Esta franja se superpone con otra del mismo día',
      });
    }
  });
export type SaveBusinessHoursInput = z.infer<typeof saveBusinessHoursSchema>;

// ─── Policies ─────────────────────────────────────────────────────────────────

/** Up to 90 days, in minutes. */
const minutesSchema = z
  .number()
  .int('Usá minutos enteros')
  .min(1, 'Tiene que ser al menos 1 minuto')
  .max(90 * MINUTES_PER_DAY, 'Usá como máximo 90 días');

export const slaPolicySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  priority: ticketPrioritySchema,
  firstResponseMinutes: z.number().int(),
  resolutionMinutes: z.number().int(),
  /** `null`: the clock runs 24/7. */
  businessHours: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  isActive: z.boolean(),
});
export type SlaPolicy = z.infer<typeof slaPolicySchema>;

const policyFields = z.object({
  name: nameSchema,
  priority: ticketPrioritySchema,
  firstResponseMinutes: minutesSchema,
  resolutionMinutes: minutesSchema,
  businessHoursId: z.preprocess((v) => (v === '' ? null : v), z.uuid().nullable()),
  isActive: z.boolean(),
});

const responseBeforeResolution = (value: {
  firstResponseMinutes?: number;
  resolutionMinutes?: number;
}) =>
  value.firstResponseMinutes === undefined ||
  value.resolutionMinutes === undefined ||
  value.firstResponseMinutes <= value.resolutionMinutes;
const responseIssue = {
  message: 'La primera respuesta no puede tardar más que la resolución',
  path: ['firstResponseMinutes'],
};

export const createSlaPolicySchema = policyFields
  .extend({
    businessHoursId: policyFields.shape.businessHoursId.optional(),
    isActive: z.boolean().default(true),
  })
  .refine(responseBeforeResolution, responseIssue);
export type CreateSlaPolicyInput = z.infer<typeof createSlaPolicySchema>;

export const updateSlaPolicySchema = policyFields
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Enviá al menos un campo')
  .refine(responseBeforeResolution, responseIssue);
export type UpdateSlaPolicyInput = z.infer<typeof updateSlaPolicySchema>;

/** Share of the time after which an SLA is «en riesgo» (RF-36). */
export const SLA_WARNING_RATIO = 0.8;
