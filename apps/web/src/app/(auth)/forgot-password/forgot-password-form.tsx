'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { type ForgotPasswordInput, forgotPasswordSchema } from '@helpdesk/shared';
import { MailCheck } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { FormError } from '@/components/auth/form-error';
import { Segmented } from '@/components/auth/segmented';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';
import { apiFetch } from '@/lib/api-client';
import { applyApiError } from '@/lib/form-errors';

export function ForgotPasswordForm() {
  const params = useSearchParams();
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<ForgotPasswordInput>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: '', type: params.get('type') === 'customer' ? 'customer' : 'staff' },
  });
  const type = form.watch('type');
  const { errors, isSubmitting } = form.formState;

  async function onSubmit(values: ForgotPasswordInput) {
    setFormError(null);
    try {
      await apiFetch('/auth/forgot-password', { method: 'POST', json: values });
      setSentTo(values.email);
    } catch (error) {
      setFormError(applyApiError(error, form.setError, ['email']));
    }
  }

  if (sentTo) {
    return (
      <div className="flex flex-col gap-5">
        <div className="grid size-12 place-items-center rounded-xl bg-surface text-ink-2 shadow-ring">
          <MailCheck aria-hidden className="size-5" strokeWidth={1.75} />
        </div>
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.025em]">Revisá tu email</h1>
          <p className="mt-1 text-[13.5px] text-ink-2">
            Si <span className="font-medium text-ink">{sentTo}</span> tiene una cuenta, te mandamos
            un enlace para elegir una contraseña nueva. Vence en 30 minutos.
          </p>
        </div>
        <Button asChild variant="secondary" size="block">
          <Link href={`/login?type=${type}`}>Volver a iniciar sesión</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.025em]">Recuperá tu contraseña</h1>
        <p className="mt-1 text-[13.5px] text-ink-2">
          Te mandamos un enlace para elegir una nueva.
        </p>
      </div>
      <form noValidate onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4">
        <Segmented
          label="Tipo de cuenta"
          value={type}
          onChange={(value) => form.setValue('type', value)}
          options={[
            { value: 'staff', label: 'Personal' },
            { value: 'customer', label: 'Cliente' },
          ]}
        />
        <Field label="Email" error={errors.email?.message}>
          {(props) => (
            <Input
              type="email"
              autoComplete="email"
              autoFocus
              {...props}
              {...form.register('email')}
            />
          )}
        </Field>
        <FormError message={formError} />
        <Button type="submit" size="block" loading={isSubmitting}>
          {isSubmitting ? 'Enviando…' : 'Enviar enlace'}
        </Button>
      </form>
      <p className="text-center text-[13.5px]">
        <Link
          href={`/login?type=${type}`}
          className="text-ink-2 underline-offset-4 hover:text-ink hover:underline"
        >
          Volver a iniciar sesión
        </Link>
      </p>
    </div>
  );
}
