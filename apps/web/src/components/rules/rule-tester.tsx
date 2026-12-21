'use client';

import {
  type TestRulesInput,
  type TestRulesResult,
  type TicketChannel,
  type TicketPriority,
} from '@helpdesk/shared';
import { useMutation } from '@tanstack/react-query';
import { FlaskConical } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { FormError } from '@/components/auth/form-error';
import { PriorityIndicator, TagPill } from '@/components/tickets/indicators';
import { useTags } from '@/components/tickets/use-catalog';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/field';
import { apiFetch } from '@/lib/api-client';
import { errorMessage } from '@/lib/errors';
import { useRuleOptions } from './use-rule-options';

const reasonText = {
  no_team: 'Ninguna regla lo manda a un equipo, así que queda sin asignar.',
  manual: 'El equipo reparte a mano: queda en la cola hasta que alguien lo tome.',
  no_candidates:
    'Ahora no hay agentes conectados con lugar libre: queda en la cola y se asigna cuando alguno se conecte.',
} as const;

const strategyText = {
  rule: 'por la regla',
  round_robin: 'por turnos',
  least_loaded: 'por menor carga',
  manual: 'a mano',
} as const;

/** «Probar reglas»: what would happen to a ticket like this one, without creating it. */
export function RuleTester() {
  const { field } = useRuleOptions();
  const tags = useTags();
  const [form, setForm] = useState({
    subject: '',
    priority: 'medium' as TicketPriority,
    channel: 'portal' as TicketChannel,
    categoryId: '',
    departmentId: '',
    companyId: '',
  });
  const test = useMutation({
    mutationFn: (body: TestRulesInput) =>
      apiFetch<TestRulesResult>('/assignment-rules/test', { method: 'POST', json: body }),
  });
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    test.mutate({
      ...form,
      categoryId: form.categoryId || null,
      departmentId: form.departmentId || null,
      companyId: form.companyId || null,
    });
  };
  const result = test.data;

  return (
    <section className="rounded-lg bg-surface px-4 py-3 shadow-ring lg:sticky lg:top-4">
      <h2 className="mb-1 flex items-center gap-1.5 text-[14px] font-semibold">
        <FlaskConical aria-hidden className="size-4 text-ink-3" strokeWidth={1.75} />
        Probar reglas
      </h2>
      <p className="mb-3 text-[12.5px] text-ink-3">
        Simulá un ticket para ver qué reglas coinciden y a quién se asignaría. No crea nada.
      </p>
      <form noValidate className="flex flex-col gap-3" onSubmit={submit}>
        <Field label="Asunto">
          {(props) => (
            <Input
              {...props}
              placeholder="No puedo descargar la factura"
              value={form.subject}
              onChange={(e) => set({ subject: e.target.value })}
            />
          )}
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Prioridad">
            {(props) => (
              <Select
                {...props}
                value={form.priority}
                onChange={(e) => set({ priority: e.target.value as TicketPriority })}
              >
                {field.priority.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Canal">
            {(props) => (
              <Select
                {...props}
                value={form.channel}
                onChange={(e) => set({ channel: e.target.value as TicketChannel })}
              >
                {field.channel.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        {(
          [
            ['categoryId', 'Categoría', field.category],
            ['departmentId', 'Departamento', field.department],
            ['companyId', 'Empresa del cliente', field.company],
          ] as const
        ).map(([key, label, options]) => (
          <Field key={key} label={label} optional>
            {(props) => (
              <Select {...props} value={form[key]} onChange={(e) => set({ [key]: e.target.value })}>
                <option value="">Ninguna</option>
                {options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        ))}
        <Button
          type="submit"
          variant="secondary"
          loading={test.isPending}
          disabled={form.subject.trim() === ''}
        >
          {test.isPending ? 'Probando…' : 'Probar'}
        </Button>
        <FormError message={test.isError ? errorMessage(test.error) : undefined} />
      </form>

      {result ? (
        <div
          aria-live="polite"
          className="mt-4 flex flex-col gap-2 rounded-md bg-surface-2 p-3 text-[13px]"
        >
          <p>
            <span className="text-ink-3">Reglas: </span>
            {result.matched.length === 0
              ? 'ninguna coincide'
              : result.matched.map((r) => `«${r.name}»`).join(', ')}
          </p>
          <p className="flex items-center gap-2">
            <span className="text-ink-3">Prioridad: </span>
            <PriorityIndicator priority={result.priority} />
          </p>
          <p>
            <span className="text-ink-3">Equipo: </span>
            {result.team?.name ?? 'sin equipo'}
          </p>
          {result.tags.length > 0 ? (
            <p className="flex flex-wrap items-center gap-1.5">
              <span className="text-ink-3">Etiquetas: </span>
              {result.tags.map((t) => (
                <TagPill
                  key={t.id}
                  tag={tags.data?.find((x) => x.id === t.id) ?? { ...t, color: '#71717A' }}
                />
              ))}
            </p>
          ) : null}
          <p className="font-medium">
            {result.assignee
              ? `Se asignaría a ${result.assignee.name}${result.strategy ? ` ${strategyText[result.strategy]}` : ''}.`
              : result.reason
                ? reasonText[result.reason]
                : 'Quedaría sin asignar.'}
          </p>
        </div>
      ) : null}
    </section>
  );
}
