import { z } from 'zod';

/** `:id` route params are UUIDs: anything else is a 400, not a database error. */
export const idParamsSchema = z.object({ id: z.uuid('El id no es válido') });
