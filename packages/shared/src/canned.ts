import { z } from 'zod';

/** Canned responses (RF-23): text an agent inserts in a reply, with `{{variables}}`. */

export const cannedResponseSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  body: z.string(),
  /** Shared ones belong to everybody; the rest to `owner`. */
  shared: z.boolean(),
  owner: z.object({ id: z.uuid(), fullName: z.string() }).nullable(),
  updatedAt: z.iso.datetime(),
});
export type CannedResponse = z.infer<typeof cannedResponseSchema>;

const fields = z.object({
  title: z
    .string()
    .trim()
    .min(2, 'Usá al menos 2 caracteres')
    .max(100, 'Usá como máximo 100 caracteres'),
  body: z
    .string()
    .trim()
    .min(2, 'Escribí la respuesta')
    .max(5000, 'Usá como máximo 5000 caracteres'),
  shared: z.boolean(),
});

export const createCannedResponseSchema = fields.extend({ shared: z.boolean().default(false) });
export type CreateCannedResponseInput = z.infer<typeof createCannedResponseSchema>;

export const updateCannedResponseSchema = fields
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Enviá al menos un campo');
export type UpdateCannedResponseInput = z.infer<typeof updateCannedResponseSchema>;

export interface CannedContext {
  customer: { fullName: string; email: string; company?: { name: string } | null };
  ticket: { number: number; subject: string };
  agent: { fullName: string };
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/** The variables the editor offers, with what they turn into. */
export const cannedVariables = [
  { key: 'customer.name', label: 'Nombre del cliente' },
  { key: 'customer.firstName', label: 'Nombre de pila del cliente' },
  { key: 'customer.email', label: 'Email del cliente' },
  { key: 'company.name', label: 'Empresa del cliente' },
  { key: 'ticket.number', label: 'Número del ticket' },
  { key: 'ticket.subject', label: 'Asunto del ticket' },
  { key: 'agent.name', label: 'Tu nombre' },
  { key: 'agent.firstName', label: 'Tu nombre de pila' },
] as const;

function resolve(key: string, ctx: CannedContext): string | undefined {
  switch (key) {
    case 'customer.name':
      return ctx.customer.fullName;
    case 'customer.firstName':
      return firstName(ctx.customer.fullName);
    case 'customer.email':
      return ctx.customer.email;
    case 'company.name':
      return ctx.customer.company?.name ?? '';
    case 'ticket.number':
      return `#${ctx.ticket.number}`;
    case 'ticket.subject':
      return ctx.ticket.subject;
    case 'agent.name':
      return ctx.agent.fullName;
    case 'agent.firstName':
      return firstName(ctx.agent.fullName);
    default:
      return undefined;
  }
}

/** Replaces `{{ variable }}` with the ticket's values. Unknown variables stay as they are. */
export function renderCannedResponse(body: string, ctx: CannedContext): string {
  return body.replace(/\{\{\s*([a-zA-Z.]+)\s*\}\}/g, (whole, key: string) => {
    return resolve(key, ctx) ?? whole;
  });
}
