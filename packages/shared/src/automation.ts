import { z } from 'zod';
import { ticketChannelSchema, ticketPrioritySchema } from './enums.js';

/** Assignment rules (RF-38, RF-39, SPEC §5.6). Conditions and actions are stored as JSON. */

// ─── Conditions ───────────────────────────────────────────────────────────────

export const ruleFields = [
  'subject',
  'priority',
  'channel',
  'category',
  'department',
  'company',
] as const;
export type RuleField = (typeof ruleFields)[number];

export const ruleOps = ['eq', 'neq', 'in', 'contains', 'not_contains'] as const;
export type RuleOp = (typeof ruleOps)[number];

/** Which operators each field accepts. Text fields compare words, the rest compare values. */
export const opsByField: Record<RuleField, readonly RuleOp[]> = {
  subject: ['contains', 'not_contains'],
  priority: ['eq', 'neq', 'in'],
  channel: ['eq', 'neq', 'in'],
  category: ['eq', 'neq', 'in'],
  department: ['eq', 'neq', 'in'],
  company: ['eq', 'neq', 'in'],
};

const textValue = z
  .string()
  .trim()
  .min(2, 'Escribí al menos 2 caracteres')
  .max(100, 'Usá como máximo 100 caracteres');

/** What a value must look like for a field (a priority, a channel, an id or words). */
const valueSchemaFor = (field: RuleField): z.ZodType => {
  switch (field) {
    case 'subject':
      return textValue;
    case 'priority':
      return ticketPrioritySchema;
    case 'channel':
      return ticketChannelSchema;
    default:
      return z.uuid('Elegí un valor de la lista');
  }
};

export const ruleConditionSchema = z
  .object({
    field: z.enum(ruleFields),
    op: z.enum(ruleOps),
    value: z.union([z.string(), z.array(z.string()).min(1).max(20)]),
  })
  .superRefine((condition, ctx) => {
    if (!opsByField[condition.field].includes(condition.op)) {
      ctx.addIssue({
        code: 'custom',
        path: ['op'],
        message: 'Ese operador no aplica a este campo',
      });
      return;
    }
    const expectsList = condition.op === 'in';
    if (expectsList !== Array.isArray(condition.value)) {
      ctx.addIssue({
        code: 'custom',
        path: ['value'],
        message: expectsList ? 'Elegí uno o más valores' : 'Elegí un solo valor',
      });
      return;
    }
    const schema = valueSchemaFor(condition.field);
    const values = Array.isArray(condition.value) ? condition.value : [condition.value];
    values.forEach((value, i) => {
      const parsed = schema.safeParse(value);
      if (!parsed.success) {
        ctx.addIssue({
          code: 'custom',
          path: Array.isArray(condition.value) ? ['value', i] : ['value'],
          message: parsed.error.issues[0]?.message ?? 'Valor inválido',
        });
      }
    });
  });
export type RuleCondition = z.infer<typeof ruleConditionSchema>;

// ─── Actions ──────────────────────────────────────────────────────────────────

export const ruleActionTypes = ['set_team', 'set_assignee', 'set_priority', 'add_tag'] as const;
export type RuleActionType = (typeof ruleActionTypes)[number];

export const ruleActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('set_team'), value: z.uuid('Elegí un equipo') }),
  z.object({ type: z.literal('set_assignee'), value: z.uuid('Elegí un agente') }),
  z.object({ type: z.literal('set_priority'), value: ticketPrioritySchema }),
  z.object({ type: z.literal('add_tag'), value: z.uuid('Elegí una etiqueta') }),
]);
export type RuleAction = z.infer<typeof ruleActionSchema>;

// ─── Rules ────────────────────────────────────────────────────────────────────

export const matchModes = ['all', 'any'] as const;
export type MatchMode = (typeof matchModes)[number];

export const assignmentRuleSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  position: z.number().int(),
  isActive: z.boolean(),
  matchMode: z.enum(matchModes),
  conditions: z.array(ruleConditionSchema),
  actions: z.array(ruleActionSchema),
  /** Stop evaluating the next rules once this one matches. */
  stopProcessing: z.boolean(),
});
export type AssignmentRule = z.infer<typeof assignmentRuleSchema>;

const ruleFieldsSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Usá al menos 2 caracteres')
    .max(100, 'Usá como máximo 100 caracteres'),
  isActive: z.boolean(),
  matchMode: z.enum(matchModes),
  conditions: z
    .array(ruleConditionSchema)
    .min(1, 'Agregá al menos una condición')
    .max(10, 'Usá como máximo 10 condiciones'),
  actions: z
    .array(ruleActionSchema)
    .min(1, 'Agregá al menos una acción')
    .max(10, 'Usá como máximo 10 acciones'),
  stopProcessing: z.boolean(),
});

/** One action of each type, except tags (several tags are fine). */
const uniqueActions = (value: { actions?: RuleAction[] }) => {
  if (!value.actions) return true;
  const single = value.actions.filter((a) => a.type !== 'add_tag').map((a) => a.type);
  return new Set(single).size === single.length;
};
const uniqueActionsIssue = {
  message: 'Usá cada acción una sola vez (salvo agregar etiqueta)',
  path: ['actions'],
};

export const createAssignmentRuleSchema = ruleFieldsSchema
  .extend({
    isActive: z.boolean().default(true),
    matchMode: z.enum(matchModes).default('all'),
    stopProcessing: z.boolean().default(true),
  })
  .refine(uniqueActions, uniqueActionsIssue);
export type CreateAssignmentRuleInput = z.infer<typeof createAssignmentRuleSchema>;

export const updateAssignmentRuleSchema = ruleFieldsSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Enviá al menos un campo')
  .refine(uniqueActions, uniqueActionsIssue);
export type UpdateAssignmentRuleInput = z.infer<typeof updateAssignmentRuleSchema>;

export const reorderRulesSchema = z.object({
  ids: z.array(z.uuid()).min(1).max(200),
});
export type ReorderRulesInput = z.infer<typeof reorderRulesSchema>;

// ─── Simulation (POST /assignment-rules/test) ─────────────────────────────────

const optionalId = z.preprocess((v) => (v === '' ? null : v), z.uuid().nullable()).optional();

export const testRulesSchema = z.object({
  subject: z.string().trim().min(1, 'Escribí un asunto de ejemplo').max(200),
  priority: ticketPrioritySchema.default('medium'),
  channel: ticketChannelSchema.default('portal'),
  categoryId: optionalId,
  departmentId: optionalId,
  companyId: optionalId,
});
export type TestRulesInput = z.infer<typeof testRulesSchema>;

const ref = z.object({ id: z.uuid(), name: z.string() });

export const noAssigneeReasons = ['no_team', 'manual', 'no_candidates'] as const;
export type NoAssigneeReason = (typeof noAssigneeReasons)[number];

export const testRulesResultSchema = z.object({
  /** Rules that matched, in evaluation order. */
  matched: z.array(ref),
  priority: ticketPrioritySchema,
  team: ref.nullable(),
  tags: z.array(ref),
  /** Who would get it right now (a set_assignee action or the team's strategy). */
  assignee: ref.nullable(),
  strategy: z.enum(['rule', 'round_robin', 'least_loaded', 'manual']).nullable(),
  /** Why nobody would get it. */
  reason: z.enum(noAssigneeReasons).nullable(),
});
export type TestRulesResult = z.infer<typeof testRulesResultSchema>;
