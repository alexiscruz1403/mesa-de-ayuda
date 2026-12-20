'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { passwordSchema } from '@helpdesk/shared';
import { CircleCheck } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { FormError } from '@/components/auth/form-error';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';
import { apiFetch } from '@/lib/api-client';
import { applyApiError } from '@/lib/form-errors';

const formSchema = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, {
    path: ['confirm'],
    message: 'Las contraseñas no coinciden',
  });
type FormValues = z.infer<typeof formSchema>;

export function ResetPasswordForm() {
  const params = useSearchParams();
  const token = params.get('token') ?? '';
  const type = params.get('type') === 'customer' ? 'customer' : 'staff';
  const [done, setDone] = useState(false);
  const [formError, setFormError] = useState<string | null>(
    token ? null : 'El enlace está incompleto. Abrilo de nuevo desde el email.',
  );
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { password: '', confirm: '' },
  });
  const { errors, isSubmitting } = form.formState;

  async function onSubmit(values: FormValues) {
    setFormError(null);
    try {
      await apiFetch('/auth/reset-password', {
        method: 'POST',
        json: { token, password: values.password },
      });
      setDone(true);
    } catch (error) {
      setFormError(applyApiError(error, form.setError, ['password']));
    }
  }

  if (done) {
    return (
      <div className="flex flex-col gap-5">
        <div className="grid size-12 place-items-center rounded-xl bg-ok-soft text-ok-ink">
          <CircleCheck aria-hidden className="size-5" strokeWidth={1.75} />
        </div>
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.025em]">
            Listo, ya tenés contraseña nueva
          </h1>
          <p className="mt-1 text-[13.5px] text-ink-2">
            Por seguridad cerramos las sesiones abiertas. Entrá con la nueva.
          </p>
        </div>
        <Button asChild size="block">
          <Link href={`/login?type=${type}`}>Iniciar sesión</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.025em]">Elegí una contraseña</h1>
        <p className="mt-1 text-[13.5px] text-ink-2">Usá al menos 8 caracteres.</p>
      </div>
      <form noValidate onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4">
        <Field label="Contraseña nueva" error={errors.password?.message}>
          {(props) => (
            <Input
              type="password"
              autoComplete="new-password"
              autoFocus
              {...props}
              {...form.register('password')}
            />
          )}
        </Field>
        <Field label="Repetí la contraseña" error={errors.confirm?.message}>
          {(props) => (
            <Input
              type="password"
              autoComplete="new-password"
              {...props}
              {...form.register('confirm')}
            />
          )}
        </Field>
        <FormError message={formError} />
        <Button type="submit" size="block" loading={isSubmitting} disabled={!token}>
          {isSubmitting ? 'Guardando…' : 'Guardar contraseña'}
        </Button>
      </form>
      <p className="text-center text-[13.5px]">
        <Link
          href={`/forgot-password?type=${type}`}
          className="text-ink-2 underline-offset-4 hover:text-ink hover:underline"
        >
          Pedir un enlace nuevo
        </Link>
      </p>
    </div>
  );
}
