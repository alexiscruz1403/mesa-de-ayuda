import { z } from 'zod';

const nameSchema = (max: number) =>
  z
    .string()
    .trim()
    .min(2, 'Usá al menos 2 caracteres')
    .max(max, `Usá como máximo ${max} caracteres`);

// ─── Categories (RF-52) ────────────────────────────────────────────────────────

export const categorySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  defaultDepartment: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  isActive: z.boolean(),
  ticketCount: z.number().int(),
});
export type Category = z.infer<typeof categorySchema>;

export const createCategorySchema = z.object({
  name: nameSchema(100),
  defaultDepartmentId: z.preprocess((v) => (v === '' ? null : v), z.uuid().nullable()).optional(),
  isActive: z.boolean().optional(),
});
export type CreateCategoryInput = z.infer<typeof createCategorySchema>;

export const updateCategorySchema = createCategorySchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Enviá al menos un campo');
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;

// ─── Tags ──────────────────────────────────────────────────────────────────────

export const tagColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Usá un color como #3B82F6')
  .transform((value) => value.toUpperCase());

export const tagSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  color: z.string(),
});
export type Tag = z.infer<typeof tagSchema>;

export const tagWithCountSchema = tagSchema.extend({ ticketCount: z.number().int() });
export type TagWithCount = z.infer<typeof tagWithCountSchema>;

export const createTagSchema = z.object({
  name: nameSchema(50),
  color: tagColorSchema.default('#71717A'),
});
export type CreateTagInput = z.infer<typeof createTagSchema>;

export const updateTagSchema = z
  .object({ name: nameSchema(50), color: tagColorSchema })
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Enviá al menos un campo');
export type UpdateTagInput = z.infer<typeof updateTagSchema>;
