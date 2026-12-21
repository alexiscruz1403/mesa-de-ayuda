import { z } from 'zod';

/** `GET /settings`: public configuration (SPEC §6 "Configuración y salud"). */
export const publicSettingsSchema = z.object({
  companyName: z.string(),
  /** False when R2 is not configured: the UI hides "Adjuntar". */
  attachmentsEnabled: z.boolean(),
});
export type PublicSettings = z.infer<typeof publicSettingsSchema>;
