'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { type GeneralSettings, generalSettingsSchema } from '@helpdesk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { FormError } from '@/components/auth/form-error';
import { PageHeader } from '@/components/page-header';
import { NotSaved, QueryError } from '@/components/query-state';
import { FormSkeleton } from '@/components/skeletons';
import { Button } from '@/components/ui/button';
import { Checkbox, Field, Input } from '@/components/ui/field';
import { useSettings } from '@/components/chat/uploads';
import { apiFetch } from '@/lib/api-client';
import { applyApiError } from '@/lib/form-errors';
import { queryKeys } from '@/lib/query-keys';
import { useFormGuard } from '@/lib/unsaved';
import { WidgetSnippet } from './integrations';

const fields = [
  'companyName',
  'autoCloseDays',
  'reopenWindowDays',
  'autoEscalateUrgent',
  'widgetEnabled',
  'aiClassification',
  'aiSuggestions',
] as const;

/** General settings (admin): company name, ticket lifecycle, escalation, widget, email and AI. */
export function SettingsScreen() {
  const settings = useQuery({
    queryKey: queryKeys.generalSettings,
    queryFn: () => apiFetch<GeneralSettings>('/settings/general'),
  });

  return (
    <>
      <PageHeader title="Configuración" refresh={[queryKeys.settings]} />
      {settings.isPending && settings.isPaused ? (
        <NotSaved />
      ) : settings.isPending ? (
        <FormSkeleton sections={[1, 2, 3]} className="max-w-[640px]" />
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
  const publicSettings = useSettings().data;
  const form = useForm<GeneralSettings>({
    resolver: zodResolver(generalSettingsSchema),
    defaultValues: initial,
  });
  const { errors, isDirty } = form.formState;

  // Newer data from the server never replaces what the person is editing.
  useEffect(() => form.reset(initial, { keepDirty: true, keepDirtyValues: true }), [initial, form]);

  const save = useMutation({
    mutationFn: (values: GeneralSettings) =>
      apiFetch<GeneralSettings>('/settings', { method: 'PATCH', json: values }),
    onSuccess: (saved) => {
      toast.success('Guardamos la configuración');
      form.reset(saved);
      queryClient.setQueryData(queryKeys.generalSettings, saved);
      // The public settings carry the company name.
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings });
    },
    onError: (error) => applyApiError(error, form.setError, [...fields]),
  });

  useFormGuard(form, {
    save: (values) => save.mutateAsync(values),
    onDiscard: () => form.reset(initial),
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

      <section className="flex flex-col gap-4 rounded-lg bg-surface p-5 shadow-ring">
        <h2 className="text-[14px] font-semibold">Widget de chat</h2>
        <Checkbox
          label="Recibir consultas desde el chat de tu sitio"
          hint="Si lo desactivás, no se abren conversaciones nuevas; las que ya empezaron siguen."
          {...form.register('widgetEnabled')}
        />
        <WidgetSnippet />
      </section>

      <section className="flex flex-col gap-2 rounded-lg bg-surface p-5 shadow-ring">
        <h2 className="text-[14px] font-semibold">Tickets por email</h2>
        <p className="text-[13.5px] text-ink-2">
          {publicSettings?.inboundEmail ? (
            <>
              Los emails a <b className="font-semibold">{publicSettings.inboundEmail}</b> abren un
              ticket. Las respuestas del equipo se leen en el portal.
            </>
          ) : (
            'Desactivado. Se activa en el servidor, con la dirección y el webhook de Resend.'
          )}
        </p>
      </section>

      <section className="flex flex-col gap-3 rounded-lg bg-surface p-5 shadow-ring">
        <h2 className="text-[14px] font-semibold">Inteligencia artificial</h2>
        <p className="text-[13.5px] text-ink-2">
          {publicSettings && !publicSettings.aiAvailable
            ? 'Falta la clave de Google Gemini en el servidor: estas opciones no tienen efecto hasta cargarla.'
            : 'Usa Google Gemini. En el nivel gratis, Google puede usar el texto para mejorar sus productos: no enviamos nombre, email ni empresa del cliente, ni las notas internas.'}
        </p>
        <Checkbox
          label="Clasificar los tickets nuevos"
          hint="Completa la categoría si falta y ajusta la prioridad de los que abre el cliente, antes de las reglas de asignación."
          {...form.register('aiClassification')}
        />
        <Checkbox
          label="Sugerir respuestas"
          hint="El agente pide un borrador, lo revisa y lo envía. Nunca se envía solo."
          {...form.register('aiSuggestions')}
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
