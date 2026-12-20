import { z } from 'zod';
import { assignStrategySchema, presenceStatusSchema, staffRoleSchema } from './enums.js';

const nameSchema = z
  .string()
  .trim()
  .min(2, 'Usá al menos 2 caracteres')
  .max(100, 'Usá como máximo 100 caracteres');

const descriptionSchema = z.string().trim().max(500, 'Usá como máximo 500 caracteres');

export const departmentSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  teamCount: z.number().int(),
  createdAt: z.iso.datetime(),
});
export type Department = z.infer<typeof departmentSchema>;

export const createDepartmentSchema = z.object({
  name: nameSchema,
  description: descriptionSchema.nullish(),
});
export type CreateDepartmentInput = z.infer<typeof createDepartmentSchema>;

export const updateDepartmentSchema = createDepartmentSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Enviá al menos un campo');
export type UpdateDepartmentInput = z.infer<typeof updateDepartmentSchema>;

export const teamMemberSchema = z.object({
  userId: z.uuid(),
  fullName: z.string(),
  email: z.string(),
  role: staffRoleSchema,
  presence: presenceStatusSchema,
  isActive: z.boolean(),
  isLead: z.boolean(),
  joinedAt: z.iso.datetime(),
});
export type TeamMember = z.infer<typeof teamMemberSchema>;

export const teamSchema = z.object({
  id: z.uuid(),
  departmentId: z.uuid(),
  departmentName: z.string(),
  name: z.string(),
  assignStrategy: assignStrategySchema,
  members: z.array(teamMemberSchema),
  createdAt: z.iso.datetime(),
});
export type Team = z.infer<typeof teamSchema>;

export const listTeamsQuerySchema = z.object({ departmentId: z.uuid().optional() });

export const createTeamSchema = z.object({
  departmentId: z.uuid('Elegí un departamento'),
  name: nameSchema,
  assignStrategy: assignStrategySchema.default('round_robin'),
});
export type CreateTeamInput = z.infer<typeof createTeamSchema>;

export const updateTeamSchema = z
  .object({ name: nameSchema, assignStrategy: assignStrategySchema })
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Enviá al menos un campo');
export type UpdateTeamInput = z.infer<typeof updateTeamSchema>;

/** `POST /teams/:id/members`: adds the member or updates isLead if already there. */
export const addTeamMemberSchema = z.object({
  userId: z.uuid('Elegí un usuario'),
  isLead: z.boolean().default(false),
});
export type AddTeamMemberInput = z.infer<typeof addTeamMemberSchema>;
