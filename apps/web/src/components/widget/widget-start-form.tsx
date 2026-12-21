'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  type CreateWidgetSessionInput,
  type WidgetSession,
  createWidgetSessionSchema,
} from '@helpdesk/shared';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { FormError } from '@/components/auth/form-error';
import { Button } from '@/components/ui/button';
import { Field, Input, Textarea } from '@/components/ui/field';
import { apiRequest } from '@/lib/api-client';
import { applyApiError } from '@/lib/form-errors';

/** iOS zooms into inputs under 16 px. */
const touchText = 'pointer-coarse:text-[16px]';

export function WidgetStartForm({
  initial,
  onStarted,
}: {
  initial: { name: string; email: string };
  onStarted: (session: WidgetSession, visitor: { name: string; email: string }) => void;
}) {
  const form = useForm<CreateWidgetSessionInput>({
    resolver: zodResolver(createWidgetSessionSchema),
    defaultValues: { ...initial, message: '' },
  });
  const { errors } = form.formState;
  const start = useMutation({
    mutationFn: (values: CreateWidgetSessionInput) =>
      apiRequest<WidgetSession>('/widget/sessions', { method: 'POST', json: values }),
    onSuccess: (session, values) => onStarted(session, { name: values.name, email: values.email }),
    onError: (error) => applyApiError(error, form.setError, ['name', 'email', 'message']),
  });

  return (
    <form
      noValidate
      onSubmit={form.handleSubmit((values) => start.mutate(values))}
      className="flex flex-1 flex-col gap-4 overflow-y-auto p-4"
    >
      <div>
        <h2 className="text-[17px] font-semibold tracking-[-0.015em]">¿En qué te ayudamos?</h2>
        <p className="mt-1 text-[13.5px] text-ink-2">
          Contanos qué pasa y te respondemos acá mismo.
        </p>
      </div>
      <Field label="Nombre" error={errors.name?.message}>
        {(props) => (
          <Input autoComplete="name" className={touchText} {...props} {...form.register('name')} />
        )}
      </Field>
      <Field
        label="Email"
        hint="Para que puedas seguir la consulta después."
        error={errors.email?.message}
      >
        {(props) => (
          <Input
            type="email"
            inputMode="email"
            autoComplete="email"
            className={touchText}
            {...props}
            {...form.register('email')}
          />
        )}
      </Field>
      <Field label="Mensaje" error={errors.message?.message}>
        {(props) => (
          <Textarea rows={4} className={touchText} {...props} {...form.register('message')} />
        )}
      </Field>
      <FormError message={errors.root?.server?.message} />
      <Button type="submit" size="block" loading={start.isPending}>
        {start.isPending ? 'Enviando…' : 'Iniciar el chat'}
      </Button>
    </form>
  );
}
