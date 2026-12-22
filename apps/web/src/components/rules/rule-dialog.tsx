'use client';

import {
  type AssignmentRule,
  type CreateAssignmentRuleInput,
  type MatchMode,
  type RuleActionType,
  type RuleField,
  type RuleOp,
  createAssignmentRuleSchema,
  opsByField,
  ruleActionTypes,
  ruleFields,
} from '@helpdesk/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { FormError } from '@/components/auth/form-error';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Checkbox, Field, Input, Select } from '@/components/ui/field';
import { ApiRequestError, apiFetch } from '@/lib/api-client';
import { errorMessage } from '@/lib/errors';
import { ruleActionLabels, ruleFieldLabels, ruleOpLabels } from '@/lib/labels';
import { queryKeys } from '@/lib/query-keys';
import { useUnsavedGuard } from '@/lib/unsaved';
import { cn } from '@/lib/utils';
import { type Option, useRuleOptions } from './use-rule-options';

type ConditionRow = { field: RuleField; op: RuleOp; value: string | string[] };
type ActionRow = { type: RuleActionType; value: string };

const emptyCondition = (): ConditionRow => ({ field: 'subject', op: 'contains', value: '' });
const emptyAction = (): ActionRow => ({ type: 'set_team', value: '' });

/** Errors of the schema by path: `conditions.0.value` → message. */
type Errors = Record<string, string>;

/** RF-38: name, conditions (all / any) and actions of an assignment rule. */
export function RuleDialog({
  open,
  rule,
  onOpenChange,
}: {
  open: boolean;
  rule: AssignmentRule | null;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const options = useRuleOptions();
  const [name, setName] = useState('');
  const [matchMode, setMatchMode] = useState<MatchMode>('all');
  const [conditions, setConditions] = useState<ConditionRow[]>([]);
  const [actions, setActions] = useState<ActionRow[]>([]);
  const [stopProcessing, setStopProcessing] = useState(true);
  const [isActive, setIsActive] = useState(true);
  const [errors, setErrors] = useState<Errors>({});

  // What the form had when it opened, to know whether there is something to lose.
  const [baseline, setBaseline] = useState('');
  const snapshot = JSON.stringify([name, matchMode, conditions, actions, stopProcessing, isActive]);

  // Fill the form each time it opens (adjusting state while rendering, not in an effect).
  const [openedFor, setOpenedFor] = useState<{ open: boolean; rule: AssignmentRule | null }>({
    open: false,
    rule: null,
  });
  if (open && (!openedFor.open || openedFor.rule !== rule)) {
    setOpenedFor({ open, rule });
    const first = {
      name: rule?.name ?? '',
      matchMode: rule?.matchMode ?? 'all',
      conditions: rule ? rule.conditions.map((c) => ({ ...c })) : [emptyCondition()],
      actions: rule ? rule.actions.map((a) => ({ ...a })) : [emptyAction()],
      stopProcessing: rule?.stopProcessing ?? true,
      isActive: rule?.isActive ?? true,
    };
    setName(first.name);
    setMatchMode(first.matchMode);
    setConditions(first.conditions);
    setActions(first.actions);
    setStopProcessing(first.stopProcessing);
    setIsActive(first.isActive);
    setBaseline(JSON.stringify(Object.values(first)));
    setErrors({});
  } else if (!open && openedFor.open) {
    setOpenedFor({ open, rule });
  }

  const save = useMutation({
    mutationFn: (body: CreateAssignmentRuleInput) =>
      rule
        ? apiFetch<AssignmentRule>(`/assignment-rules/${rule.id}`, { method: 'PATCH', json: body })
        : apiFetch<AssignmentRule>('/assignment-rules', { method: 'POST', json: body }),
    onSuccess: (saved) => {
      toast.success(rule ? 'Regla actualizada' : `Creamos la regla ${saved.name}`);
      void queryClient.invalidateQueries({ queryKey: queryKeys.assignmentRules });
      onOpenChange(false);
    },
    onError: (error) => {
      const next: Errors = {};
      if (error instanceof ApiRequestError) {
        for (const d of error.details) next[d.path] = d.message;
      }
      if (Object.keys(next).length === 0) next.root = errorMessage(error);
      setErrors(next);
    },
  });

  /** The values to send, or null after showing what is wrong. */
  const validate = () => {
    const parsed = createAssignmentRuleSchema.safeParse({
      name,
      matchMode,
      conditions,
      actions,
      stopProcessing,
      isActive,
    });
    if (!parsed.success) {
      const next: Errors = {};
      for (const issue of parsed.error.issues) {
        const path = issue.path.join('.');
        next[path] ??= issue.message;
      }
      setErrors(next);
      return null;
    }
    setErrors({});
    return parsed.data;
  };
  const submit = () => {
    const values = validate();
    if (values) save.mutate(values);
  };
  const leave = useUnsavedGuard({
    dirty: open && snapshot !== baseline,
    onSave: async () => {
      const values = validate();
      if (!values) return false;
      return save.mutateAsync(values).then(
        () => true,
        () => false,
      );
    },
    onDiscard: () => onOpenChange(false),
  });

  /** Editing a row drops its errors and the ones of its list. */
  const clearErrors = (list: 'conditions' | 'actions', i: number) =>
    setErrors((current) =>
      Object.fromEntries(
        Object.entries(current).filter(
          ([k]) => k !== list && k !== `${list}.${i}` && !k.startsWith(`${list}.${i}.`),
        ),
      ),
    );
  const setCondition = (i: number, patch: Partial<ConditionRow>) => {
    clearErrors('conditions', i);
    setConditions((rows) => rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  };
  const setAction = (i: number, patch: Partial<ActionRow>) => {
    clearErrors('actions', i);
    setActions((rows) => rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  };
  const listError = (prefix: string) =>
    errors[prefix] ??
    Object.entries(errors).find(
      ([k]) => k.startsWith(`${prefix}.`) && k.split('.').length === 2,
    )?.[1];

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next ? onOpenChange(true) : leave(() => onOpenChange(false)))}
      size="lg"
      title={rule ? 'Editar regla' : 'Nueva regla'}
      description="Se evalúa al crear cada ticket, en el orden de la lista."
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button loading={save.isPending} onClick={submit}>
            {save.isPending ? 'Guardando…' : 'Guardar'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <Field label="Nombre" error={errors.name}>
          {(props) => (
            <Input
              autoFocus
              placeholder="Facturas a Cobranzas"
              {...props}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>

        <fieldset>
          <legend className="mb-2 flex flex-wrap items-center gap-2 text-[13px] font-[550]">
            Si el ticket cumple
            <Select
              aria-label="Cuántas condiciones"
              className="h-[30px] w-auto text-[13px]"
              value={matchMode}
              onChange={(e) => setMatchMode(e.target.value as MatchMode)}
            >
              <option value="all">todas</option>
              <option value="any">alguna</option>
            </Select>
            las condiciones
          </legend>
          <div className="flex flex-col gap-2">
            {conditions.map((row, i) => (
              <ConditionEditor
                key={i}
                index={i}
                row={row}
                options={options.field}
                error={
                  errors[`conditions.${i}.value`] ??
                  errors[`conditions.${i}.op`] ??
                  errors[`conditions.${i}`]
                }
                onChange={(patch) => setCondition(i, patch)}
                onRemove={
                  conditions.length > 1
                    ? () => setConditions((rows) => rows.filter((_, j) => j !== i))
                    : undefined
                }
              />
            ))}
          </div>
          <ListFooter
            error={listError('conditions')}
            disabled={conditions.length >= 10}
            label="Agregar condición"
            onAdd={() => setConditions((rows) => [...rows, emptyCondition()])}
          />
        </fieldset>

        <fieldset>
          <legend className="mb-2 text-[13px] font-[550]">Entonces</legend>
          <div className="flex flex-col gap-2">
            {actions.map((row, i) => (
              <ActionEditor
                key={i}
                index={i}
                row={row}
                options={options.action}
                error={errors[`actions.${i}.value`] ?? errors[`actions.${i}`]}
                onChange={(patch) => setAction(i, patch)}
                onRemove={
                  actions.length > 1
                    ? () => setActions((rows) => rows.filter((_, j) => j !== i))
                    : undefined
                }
              />
            ))}
          </div>
          <ListFooter
            error={listError('actions')}
            disabled={actions.length >= 10}
            label="Agregar acción"
            onAdd={() => setActions((rows) => [...rows, { type: 'add_tag', value: '' }])}
          />
          <p className="mt-2 text-[12.5px] text-ink-3">
            El equipo y el agente no reemplazan lo que eligió una persona al crear el ticket. Con un
            equipo y sin agente, el ticket se reparte según la estrategia del equipo.
          </p>
        </fieldset>

        <div className="flex flex-col gap-3">
          <Checkbox
            label="Detener aquí"
            hint="Si esta regla coincide, no se evalúan las siguientes."
            checked={stopProcessing}
            onChange={(e) => setStopProcessing(e.target.checked)}
          />
          <Checkbox
            label="Activa"
            checked={isActive}
            onChange={(e) => setIsActive(e.target.checked)}
          />
        </div>
        <FormError message={errors.root} />
      </div>
    </Dialog>
  );
}

function ListFooter({
  error,
  disabled,
  label,
  onAdd,
}: {
  error: string | undefined;
  disabled: boolean;
  label: string;
  onAdd: () => void;
}) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-3">
      <Button variant="ghost" size="sm" disabled={disabled} onClick={onAdd}>
        <Plus aria-hidden />
        {label}
      </Button>
      {error ? <span className="text-[12.5px] text-bad-ink">{error}</span> : null}
    </div>
  );
}

const rowClass = 'grid items-start gap-2 sm:grid-cols-[150px_170px_minmax(0,1fr)_30px]';
const smallControl = 'h-[34px] text-[13.5px]';

function ConditionEditor({
  index,
  row,
  options,
  error,
  onChange,
  onRemove,
}: {
  index: number;
  row: ConditionRow;
  options: Record<Exclude<RuleField, 'subject'>, Option[]>;
  error: string | undefined;
  onChange: (patch: Partial<ConditionRow>) => void;
  onRemove?: () => void;
}) {
  const n = index + 1;
  const changeField = (field: RuleField) => {
    const op = opsByField[field][0]!;
    onChange({ field, op, value: op === 'in' ? [] : '' });
  };
  const changeOp = (op: RuleOp) => {
    const list = Array.isArray(row.value) ? row.value : row.value ? [row.value] : [];
    onChange({ op, value: op === 'in' ? list : (list[0] ?? '') });
  };
  return (
    <div>
      <div className={rowClass}>
        <Select
          aria-label={`Campo de la condición ${n}`}
          className={smallControl}
          value={row.field}
          onChange={(e) => changeField(e.target.value as RuleField)}
        >
          {ruleFields.map((f) => (
            <option key={f} value={f}>
              {ruleFieldLabels[f]}
            </option>
          ))}
        </Select>
        <Select
          aria-label={`Operador de la condición ${n}`}
          className={smallControl}
          value={row.op}
          onChange={(e) => changeOp(e.target.value as RuleOp)}
        >
          {opsByField[row.field].map((op) => (
            <option key={op} value={op}>
              {ruleOpLabels[op]}
            </option>
          ))}
        </Select>
        {row.field === 'subject' ? (
          <Input
            aria-label={`Palabras de la condición ${n}`}
            aria-invalid={error ? true : undefined}
            className={smallControl}
            placeholder="factura, cobro, pago"
            value={typeof row.value === 'string' ? row.value : row.value.join(', ')}
            onChange={(e) => onChange({ value: e.target.value })}
          />
        ) : row.op === 'in' ? (
          <MultiSelect
            label={`Valores de la condición ${n}`}
            options={options[row.field]}
            value={Array.isArray(row.value) ? row.value : []}
            invalid={!!error}
            onChange={(value) => onChange({ value })}
          />
        ) : (
          <Select
            aria-label={`Valor de la condición ${n}`}
            aria-invalid={error ? true : undefined}
            className={smallControl}
            value={typeof row.value === 'string' ? row.value : ''}
            onChange={(e) => onChange({ value: e.target.value })}
          >
            <option value="">Elegí…</option>
            {options[row.field].map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        )}
        <RemoveButton label={`Quitar la condición ${n}`} onRemove={onRemove} />
      </div>
      {row.field === 'subject' && !error ? (
        <p className="mt-1 text-[12px] text-ink-3">
          Separá las palabras con comas. No distingue mayúsculas ni tildes.
        </p>
      ) : null}
      {error ? <p className="mt-1 text-[12.5px] text-bad-ink">{error}</p> : null}
    </div>
  );
}

function ActionEditor({
  index,
  row,
  options,
  error,
  onChange,
  onRemove,
}: {
  index: number;
  row: ActionRow;
  options: Record<RuleActionType, Option[]>;
  error: string | undefined;
  onChange: (patch: Partial<ActionRow>) => void;
  onRemove?: () => void;
}) {
  const n = index + 1;
  return (
    <div>
      <div className="grid items-start gap-2 sm:grid-cols-[180px_minmax(0,1fr)_30px]">
        <Select
          aria-label={`Tipo de la acción ${n}`}
          className={smallControl}
          value={row.type}
          onChange={(e) => onChange({ type: e.target.value as RuleActionType, value: '' })}
        >
          {ruleActionTypes.map((t) => (
            <option key={t} value={t}>
              {ruleActionLabels[t]}
            </option>
          ))}
        </Select>
        <Select
          aria-label={`Valor de la acción ${n}`}
          aria-invalid={error ? true : undefined}
          className={smallControl}
          value={row.value}
          onChange={(e) => onChange({ value: e.target.value })}
        >
          <option value="">Elegí…</option>
          {options[row.type].map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
        <RemoveButton label={`Quitar la acción ${n}`} onRemove={onRemove} />
      </div>
      {error ? <p className="mt-1 text-[12.5px] text-bad-ink">{error}</p> : null}
    </div>
  );
}

function RemoveButton({ label, onRemove }: { label: string; onRemove?: () => void }) {
  if (!onRemove) return <span aria-hidden className="hidden size-[30px] sm:block" />;
  return (
    <Button variant="ghost" size="icon-sm" className="mt-0.5" aria-label={label} onClick={onRemove}>
      <X />
    </Button>
  );
}

/** Toggle chips: few options (priorities, channels, departments), no need for a combobox. */
function MultiSelect({
  label,
  options,
  value,
  invalid,
  onChange,
}: {
  label: string;
  options: Option[];
  value: string[];
  invalid: boolean;
  onChange: (value: string[]) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        'flex min-h-[34px] flex-wrap gap-1.5 rounded-md p-1',
        invalid && 'shadow-[0_0_0_1px_var(--bad)]',
      )}
    >
      {options.map((o) => {
        const on = value.includes(o.value);
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])}
            className={cn(
              'h-[26px] rounded-full px-2.5 text-[12.5px] font-medium shadow-control transition-colors duration-100',
              on ? 'bg-accent text-on-accent shadow-none' : 'bg-surface text-ink-2 hover:text-ink',
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
