'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { type GeneralSettings, generalSettingsSchema } from '@helpdesk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { FormError } from '@/components/auth/form-error';
import { PageHeader } from '@/components/page-header';
import { QueryError, RowsSkeleton } from '@/components/query-state';
import { Button } from '@/components/ui/button';
import { Checkbox, Field, Input } from '@/components/ui/field';
import { apiFetch } from '@/lib/api-client';
import { applyApiError } from '@/lib/form-errors';
import { queryKeys } from '@/lib/query-keys';

const fields = ['companyName', 'autoCloseDays', 'reopenWindowDays', 'autoEscalateUrgent'] as const;

/** General settings (admin): company name, auto-close, reopen window and escalation. */
export function SettingsScreen() {
  const settings = useQuery({
    queryKey: queryKeys.generalSettings,
    queryFn: () => apiFetch<GeneralSettings>('/settings/general'),
  });

  return (
    <>
      <PageHeader title="Configuración" />
      {settings.isPending ? (
        <section className="max-w-[640px] rounded-lg bg-surface shadow-ring">
          <RowsSkeleton rows={4} />
        </section>
      ) : settings.isError ? (
        <QueryError error={settings.error} onRetry={() => void settings.refetch()} />
      ) : (
        <SettingsForm initial={settings.data} />
      )}
    </>
  );
}

function SettingsForm({ initial }: { initial: GeneralSettings }) {
  const queryClient = useQueryClient();
  const form = useForm<GeneralSettings>({
    resolver: zodResolver(generalSettingsSchema),
    defaultValues: initial,
  });
  const { errors, isDirty } = form.formState;

  useEffect(() => form.reset(initial), [initial, form]);

  const save = useMutation({
    mutationFn: (values: GeneralSettings) =>
      apiFetch<GeneralSettings>('/settings', { method: 'PATCH', json: values }),
    onSuccess: (saved) => {
      toast.success('Guardamos la configuración');
      queryClient.setQueryData(queryKeys.generalSettings, saved);
      // The public settings carry the company name.
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings });
    },
    onError: (error) => applyApiError(error, form.setError, [...fields]),
  });

  const autoClose = useWatch({ control: form.control, name: 'autoCloseDays' });

  return (
    <form
      noValidate
      onSubmit={form.handleSubmit((v) => save.mutate(v))}
      className="flex max-w-[640px] flex-col gap-4"
    >
      <section className="flex flex-col gap-4 rounded-lg bg-surface p-5 shadow-ring">
        <h2 className="text-[14px] font-semibold">General</h2>
        <Field
          label="Nombre de la empresa"
          hint="Aparece en los emails y en el portal del cliente."
          error={errors.companyName?.message}
        >
          {(props) => <Input {...props} {...form.register('companyName')} />}
        </Field>
      </section>

      <section className="flex flex-col gap-4 rounded-lg bg-surface p-5 shadow-ring">
        <h2 className="text-[14px] font-semibold">Ciclo de vida de los tickets</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Auto-cierre (días)"
            hint={
              Number(autoClose) === 0
                ? 'Desactivado: los resueltos quedan abiertos a respuesta.'
                : 'Un ticket resuelto se cierra solo pasados estos días.'
            }
            error={errors.autoCloseDays?.message}
          >
            {(props) => (
              <Input
                type="number"
                inputMode="numeric"
                min={0}
                max={90}
                {...props}
                {...form.register('autoCloseDays', { valueAsNumber: true })}
              />
            )}
          </Field>
          <Field
            label="Ventana para reabrir (días)"
            hint="El cliente puede reabrir un ticket resuelto dentro de este plazo."
            error={errors.reopenWindowDays?.message}
          >
            {(props) => (
              <Input
                type="number"
                inputMode="numeric"
                min={0}
                max={90}
                {...props}
                {...form.register('reopenWindowDays', { valueAsNumber: true })}
              />
            )}
          </Field>
        </div>
      </section>

      <section className="flex flex-col gap-3 rounded-lg bg-surface p-5 shadow-ring">
        <h2 className="text-[14px] font-semibold">Escalamiento</h2>
        <Checkbox
          label="Reasignar los tickets urgentes que vencen su SLA"
          hint="Pasan al agente del mismo equipo con menos carga que esté en línea. Los equipos con asignación manual no se tocan."
          {...form.register('autoEscalateUrgent')}
        />
      </section>

      <FormError message={errors.root?.server?.message} />
      <div className="flex gap-2">
        <Button type="submit" loading={save.isPending} disabled={!isDirty}>
          {save.isPending ? 'Guardando…' : 'Guardar cambios'}
        </Button>
        {isDirty ? (
          <Button type="button" variant="ghost" onClick={() => form.reset(initial)}>
            Descartar
          </Button>
        ) : null}
      </div>
    </form>
  );
}
