'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  type BusinessHours,
  type SlaPolicy,
  type TicketPriority,
  createSlaPolicySchema,
  ticketPriorities,
} from '@helpdesk/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import { FormError } from '@/components/auth/form-error';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Checkbox, Field, Input, Select } from '@/components/ui/field';
import { apiFetch } from '@/lib/api-client';
import { applyApiError } from '@/lib/form-errors';
import { priorityLabels } from '@/lib/labels';
import { queryKeys } from '@/lib/query-keys';
import { useFormGuard } from '@/lib/unsaved';
import { DurationInput } from './duration-input';

type In = z.input<typeof createSlaPolicySchema>;
type Out = z.output<typeof createSlaPolicySchema>;

/** Create or edit an SLA policy (RF-32). */
export function PolicyDialog({
  open,
  policy,
  priority,
  calendars,
  onOpenChange,
}: {
  open: boolean;
  policy: SlaPolicy | null;
  /** Preselected priority for a new policy. */
  priority?: TicketPriority;
  calendars: BusinessHours[];
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const form = useForm<In, unknown, Out>({ resolver: zodResolver(createSlaPolicySchema) });
  const { errors } = form.formState;

  useEffect(() => {
    if (!open) return;
    const p = policy?.priority ?? priority ?? 'medium';
    form.reset({
      name: policy?.name ?? `Prioridad ${priorityLabels[p].toLowerCase()}`,
      priority: p,
      firstResponseMinutes: policy?.firstResponseMinutes ?? 60,
      resolutionMinutes: policy?.resolutionMinutes ?? 480,
      businessHoursId: policy ? (policy.businessHours?.id ?? '') : (calendars[0]?.id ?? ''),
      isActive: policy?.isActive ?? true,
    });
  }, [open, policy, priority, calendars, form]);

  const save = useMutation({
    mutationFn: (values: Out) =>
      policy
        ? apiFetch<SlaPolicy>(`/sla-policies/${policy.id}`, { method: 'PATCH', json: values })
        : apiFetch<SlaPolicy>('/sla-policies', { method: 'POST', json: values }),
    onSuccess: () => {
      toast.success(policy ? 'Política actualizada' : 'Creamos la política');
      void queryClient.invalidateQueries({ queryKey: queryKeys.slaPolicies });
      void queryClient.invalidateQueries({ queryKey: queryKeys.businessHours });
      onOpenChange(false);
    },
    onError: (error) =>
      applyApiError(error, form.setError, [
        'name',
        'priority',
        'firstResponseMinutes',
        'resolutionMinutes',
        'businessHoursId',
      ]),
  });

  const leave = useFormGuard(form, {
    active: open,
    save: (values) => save.mutateAsync(values),
    onDiscard: () => onOpenChange(false),
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next ? onOpenChange(true) : leave(() => onOpenChange(false)))}
      title={policy ? 'Editar política de SLA' : 'Nueva política de SLA'}
      description="Los cambios aplican a los tickets nuevos. Los abiertos conservan su vencimiento."
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" form="policy-form" loading={save.isPending}>
            {save.isPending ? 'Guardando…' : 'Guardar'}
          </Button>
        </>
      }
    >
      <form
        id="policy-form"
        noValidate
        className="flex flex-col gap-4"
        onSubmit={form.handleSubmit((v) => save.mutate(v))}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nombre" error={errors.name?.message}>
            {(props) => <Input {...props} {...form.register('name')} />}
          </Field>
          <Field label="Prioridad" error={errors.priority?.message}>
            {(props) => (
              <Select {...props} {...form.register('priority')}>
                {[...ticketPriorities].reverse().map((p) => (
                  <option key={p} value={p}>
                    {priorityLabels[p]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <Field
          label="Primera respuesta"
          hint="Tiempo hasta el primer mensaje público de un agente."
          error={errors.firstResponseMinutes?.message}
        >
          {(props) => (
            <Controller
              control={form.control}
              name="firstResponseMinutes"
              render={({ field }) => (
                <DurationInput {...props} value={field.value} onChange={field.onChange} />
              )}
            />
          )}
        </Field>
        <Field
          label="Resolución"
          hint="Tiempo hasta marcar el ticket como resuelto."
          error={errors.resolutionMinutes?.message}
        >
          {(props) => (
            <Controller
              control={form.control}
              name="resolutionMinutes"
              render={({ field }) => (
                <DurationInput {...props} value={field.value} onChange={field.onChange} />
              )}
            />
          )}
        </Field>
        <Field
          label="Horario"
          hint="Fuera del horario el reloj no corre. Sin horario corre las 24 horas, todos los días."
          error={errors.businessHoursId?.message}
        >
          {(props) => (
            <Select {...props} {...form.register('businessHoursId')}>
              <option value="">24/7 (sin horario)</option>
              {calendars.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Checkbox
          label="Activa"
          hint="Solo puede haber una política activa por prioridad."
          {...form.register('isActive')}
        />
        <FormError message={errors.root?.server?.message} />
      </form>
    </Dialog>
  );
}
