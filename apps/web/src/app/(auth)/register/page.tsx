'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { type RegisterInput, registerSchema } from '@helpdesk/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { FormError } from '@/components/auth/form-error';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';
import { PasswordInput } from '@/components/ui/password-input';
import { useSession } from '@/lib/auth/auth-provider';
import { applyApiError } from '@/lib/form-errors';
import { useFormGuard } from '@/lib/unsaved';

export default function RegisterPage() {
  const router = useRouter();
  const { register: signUp } = useSession();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<RegisterInput>({
    resolver: zodResolver(registerSchema),
    defaultValues: { fullName: '', email: '', password: '' },
  });
  const { errors, isSubmitting } = form.formState;

  useFormGuard(form, {});

  async function onSubmit(values: RegisterInput) {
    setFormError(null);
    try {
      await signUp(values);
      router.replace('/portal/tickets');
      router.refresh();
    } catch (error) {
      setFormError(applyApiError(error, form.setError, ['fullName', 'email', 'password']));
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.025em]">Creá tu cuenta</h1>
        <p className="mt-1 text-[13.5px] text-ink-2">
          Abrí consultas y seguí sus respuestas en un solo lugar.
        </p>
      </div>
      <form noValidate onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4">
        <Field label="Nombre y apellido" error={errors.fullName?.message}>
          {(props) => (
            <Input autoComplete="name" autoFocus {...props} {...form.register('fullName')} />
          )}
        </Field>
        <Field label="Email" error={errors.email?.message}>
          {(props) => (
            <Input type="email" autoComplete="email" {...props} {...form.register('email')} />
          )}
        </Field>
        <Field label="Contraseña" hint="Al menos 8 caracteres." error={errors.password?.message}>
          {(props) => (
            <PasswordInput autoComplete="new-password" {...props} {...form.register('password')} />
          )}
        </Field>
        <FormError message={formError} />
        <Button type="submit" size="block" loading={isSubmitting}>
          {isSubmitting ? 'Creando cuenta…' : 'Crear cuenta'}
        </Button>
      </form>
      <p className="text-center text-[13.5px] text-ink-2">
        ¿Ya tenés cuenta?{' '}
        <Link
          href="/login?type=customer"
          className="font-medium text-ink underline-offset-4 hover:underline"
        >
          Iniciá sesión
        </Link>
      </p>
    </div>
  );
}
