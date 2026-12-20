import { z } from 'zod';
import { emailSchema, fullNameSchema } from './auth.js';
import { presenceStatusSchema, staffRoleSchema } from './enums.js';
import { paginationQuerySchema } from './pagination.js';

const maxActiveTicketsSchema = z.coerce
  .number()
  .int('Usá un número entero')
  .min(1, 'Tiene que ser al menos 1')
  .max(200, 'Como máximo 200');

/** Staff user as the API returns it (never the password hash). */
export const userSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  fullName: z.string(),
  avatarUrl: z.string().nullable(),
  role: staffRoleSchema,
  presence: presenceStatusSchema,
  maxActiveTickets: z.number().int(),
  lastSeenAt: z.iso.datetime().nullable(),
  isActive: z.boolean(),
  createdAt: z.iso.datetime(),
  teams: z.array(z.object({ id: z.uuid(), name: z.string(), isLead: z.boolean() })),
});
export type User = z.infer<typeof userSchema>;

export const listUsersQuerySchema = paginationQuerySchema.extend({
  role: staffRoleSchema.optional(),
  presence: presenceStatusSchema.optional(),
  teamId: z.uuid().optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  q: z.string().trim().max(100).optional(),
});
export type ListUsersQuery = z.input<typeof listUsersQuerySchema>;

export const createUserSchema = z.object({
  email: emailSchema,
  fullName: fullNameSchema,
  role: staffRoleSchema,
  maxActiveTickets: maxActiveTicketsSchema.default(10),
});
export type CreateUserInput = z.infer<typeof createUserSchema>;

/** `POST /users`: the temporary password is shown once and never stored in clear. */
export const createUserResponseSchema = z.object({
  user: userSchema,
  temporaryPassword: z.string(),
  invitationSent: z.boolean(),
});
export type CreateUserResponse = z.infer<typeof createUserResponseSchema>;

export const updateUserSchema = z
  .object({
    fullName: fullNameSchema,
    role: staffRoleSchema,
    maxActiveTickets: maxActiveTicketsSchema,
    isActive: z.boolean(),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Enviá al menos un campo');
export type UpdateUserInput = z.infer<typeof updateUserSchema>;

export const updatePresenceSchema = z.object({ presence: presenceStatusSchema });
export type UpdatePresenceInput = z.infer<typeof updatePresenceSchema>;
