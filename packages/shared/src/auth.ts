import { z } from 'zod';
import { roleSchema } from './enums.js';
import { permissions } from './permissions.js';

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('Ingresá un email válido').max(254, 'El email es demasiado largo'));

export const passwordSchema = z
  .string()
  .min(8, 'Usá al menos 8 caracteres')
  .max(128, 'Usá como máximo 128 caracteres');

export const fullNameSchema = z
  .string()
  .trim()
  .min(2, 'Ingresá el nombre completo')
  .max(120, 'Usá como máximo 120 caracteres');

/** Staff (admin, supervisor, agent) and customers sign in from different tables. */
export const accountKinds = ['staff', 'customer'] as const;
export const accountKindSchema = z.enum(accountKinds);
export type AccountKind = z.infer<typeof accountKindSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  // Not passwordSchema: old passwords that do not meet the current rules still have to log in.
  password: z.string().min(1, 'Ingresá tu contraseña').max(128),
  type: accountKindSchema,
});
export type LoginInput = z.infer<typeof loginSchema>;

export const registerSchema = z.object({
  fullName: fullNameSchema,
  email: emailSchema,
  password: passwordSchema,
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const forgotPasswordSchema = z.object({
  email: emailSchema,
  type: accountKindSchema,
});
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z.object({
  token: z.string().min(20).max(200),
  password: passwordSchema,
});
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export const sessionUserSchema = z.object({
  id: z.uuid(),
  kind: accountKindSchema,
  email: z.string(),
  fullName: z.string(),
  role: roleSchema,
  avatarUrl: z.string().nullable(),
});
export type SessionUser = z.infer<typeof sessionUserSchema>;

/** Body of login, register and refresh. The refresh token travels only in the httpOnly cookie. */
export const authSessionSchema = z.object({
  accessToken: z.string(),
  user: sessionUserSchema,
  permissions: z.array(z.enum(permissions)),
});
export type AuthSession = z.infer<typeof authSessionSchema>;

/** `GET /auth/me`. */
export const meResponseSchema = authSessionSchema.omit({ accessToken: true });
export type MeResponse = z.infer<typeof meResponseSchema>;

/** Name of the cookie the web proxy reads for its optimistic redirects (value: the role). */
export const SESSION_HINT_COOKIE = 'hd_session';
