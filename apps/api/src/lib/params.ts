import { z } from 'zod';

/** `:id` route params are UUIDs: anything else is a 400, not a database error. */
export const idParamsSchema = z.object({ id: z.uuid('El id no es válido') });

/** `:number` of a ticket (#1042 travels as 1042). */
export const numberParamsSchema = z.object({
  number: z.coerce
    .number('El número de ticket no es válido')
    .int('El número de ticket no es válido')
    .positive('El número de ticket no es válido')
    .max(Number.MAX_SAFE_INTEGER),
});
