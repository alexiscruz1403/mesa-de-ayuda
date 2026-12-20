import { z } from 'zod';
import { emailSchema, fullNameSchema } from './auth.js';
import { paginationQuerySchema } from './pagination.js';

const notesSchema = z.string().trim().max(5000, 'Usá como máximo 5000 caracteres');
const phoneSchema = z
  .string()
  .trim()
  .max(30, 'Usá como máximo 30 caracteres')
  .regex(/^[+\d\s()-]*$/, 'Usá solo números, espacios y + ( ) -');

/** Empty strings from forms count as "no value". */
const nullableText = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (v === '' ? null : v), schema.nullable());

export const companySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  domain: z.string().nullable(),
  notes: z.string().nullable(),
  customerCount: z.number().int(),
  createdAt: z.iso.datetime(),
});
export type Company = z.infer<typeof companySchema>;

export const listCompaniesQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(100).optional(),
});

export const createCompanySchema = z.object({
  name: z.string().trim().min(2, 'Usá al menos 2 caracteres').max(150),
  domain: nullableText(
    z
      .string()
      .trim()
      .toLowerCase()
      .max(150)
      .regex(/^([a-z0-9-]+\.)+[a-z]{2,}$/, 'Usá un dominio como empresa.com'),
  ).optional(),
  notes: nullableText(notesSchema).optional(),
});
export type CreateCompanyInput = z.input<typeof createCompanySchema>;

export const updateCompanySchema = createCompanySchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Enviá al menos un campo');
export type UpdateCompanyInput = z.input<typeof updateCompanySchema>;

export const customerSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  fullName: z.string(),
  phone: z.string().nullable(),
  notes: z.string().nullable(),
  /** True when the customer can sign in to the portal (registered or reset a password). */
  hasAccount: z.boolean(),
  company: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Customer = z.infer<typeof customerSchema>;

export const listCustomersQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(100).optional(),
  companyId: z.uuid().optional(),
});
export type ListCustomersQuery = z.input<typeof listCustomersQuerySchema>;

export const createCustomerSchema = z.object({
  email: emailSchema,
  fullName: fullNameSchema,
  phone: nullableText(phoneSchema).optional(),
  notes: nullableText(notesSchema).optional(),
  companyId: nullableText(z.uuid()).optional(),
});
export type CreateCustomerInput = z.input<typeof createCustomerSchema>;

export const updateCustomerSchema = createCustomerSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Enviá al menos un campo');
export type UpdateCustomerInput = z.input<typeof updateCustomerSchema>;
