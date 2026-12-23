'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { type AccountKind, type LoginInput, loginSchema } from '@helpdesk/shared';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState, useSyncExternalStore } from 'react';
import { useForm } from 'react-hook-form';
import { FormError } from '@/components/auth/form-error';
import { Segmented } from '@/components/auth/segmented';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';
import { PasswordInput } from '@/components/ui/password-input';
import { useSession } from '@/lib/auth/auth-provider';
import { canVisit, homeFor, safeNext } from '@/lib/auth/routes';
import { applyApiError } from '@/lib/form-errors';

/** Demo accounts of SPEC §9: one click per role for recruiters. */
const demoAccounts: { label: string; email: string; type: AccountKind }[] = [
  { label: 'Admin', email: 'admin@demo.mesadeayuda', type: 'staff' },
  { label: 'Supervisor', email: 'supervisor@demo.mesadeayuda', type: 'staff' },
  { label: 'Agente', email: 'agente@demo.mesadeayuda', type: 'staff' },
  { label: 'Cliente', email: 'cliente@demo.mesadeayuda', type: 'customer' },
];
const DEMO_PASSWORD = 'Demo1234!';

const noSubscription = () => () => {};

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { login } = useSession();
  const [formError, setFormError] = useState<string | null>(
    params.has('expired') ? 'Tu sesión terminó. Iniciá sesión de nuevo.' : null,
  );
  /**
   * Which button is signing in: the form's or a demo account's email. It stays on after a successful
   * answer, until the next screen replaces this one: turning it off earlier looks like nothing happened.
   */
  const [pending, setPending] = useState<string | null>(null);
  const busy = pending !== null;
  // Before the scripts load, a click on a button drawn by the server would be lost.
  const hydrated = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
  const blocked = busy || !hydrated;

  const form = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: '',
      password: '',
      type: params.get('type') === 'customer' ? 'customer' : 'staff',
    },
  });
  const type = form.watch('type');
  const { errors } = form.formState;

  async function signIn(values: LoginInput, source = 'form') {
    setPending(source);
    setFormError(null);
    try {
      const session = await login(values);
      const next = safeNext(params.get('next'));
      const role = session.user.role;
      router.replace(next && canVisit(role, next) ? next : homeFor(role));
      router.refresh();
    } catch (error) {
      setFormError(applyApiError(error, form.setError, ['email', 'password']));
      setPending(null);
    }
  }

  /** Leaves the fields alone: filling them in would suggest that "Entrar" is still needed. */
  function signInAsDemo({ email, type }: (typeof demoAccounts)[number]) {
    form.clearErrors();
    return signIn({ email, password: DEMO_PASSWORD, type }, email);
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.025em]">Iniciá sesión</h1>
        <p className="mt-1 text-[13.5px] text-ink-2">
          {type === 'staff'
            ? 'Consola para agentes, supervisores y administradores.'
            : 'Seguí tus consultas en el portal.'}
        </p>
      </div>

      <form
        noValidate
        onSubmit={form.handleSubmit((values) => signIn(values))}
        className="flex flex-col gap-4"
      >
        <Segmented
          label="Tipo de cuenta"
          value={type}
          disabled={busy}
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
              readOnly={busy}
              {...props}
              {...form.register('email')}
            />
          )}
        </Field>
        <Field label="Contraseña" error={errors.password?.message}>
          {(props) => (
            <PasswordInput
              autoComplete="current-password"
              readOnly={busy}
              {...props}
              {...form.register('password')}
            />
          )}
        </Field>
        <div className="-mt-1 flex justify-end">
          <Link
            href={`/forgot-password?type=${type}`}
            className="text-[13px] text-ink-2 underline-offset-4 hover:text-ink hover:underline"
          >
            Olvidé mi contraseña
          </Link>
        </div>
        <FormError message={formError} />
        <Button type="submit" size="block" disabled={blocked} loading={pending === 'form'}>
          {pending === 'form' ? 'Entrando…' : 'Entrar'}
        </Button>
      </form>

      {type === 'customer' ? (
        <p className="text-center text-[13.5px] text-ink-2">
          ¿No tenés cuenta?{' '}
          <Link
            href="/register"
            className="font-medium text-ink underline-offset-4 hover:underline"
          >
            Registrate
          </Link>
        </p>
      ) : null}

      <div className="rounded-lg bg-surface-2 p-4 shadow-ring">
        <p className="text-[13px] font-[550]">Probá la demo</p>
        <p className="mt-0.5 text-[12.5px] text-ink-3">
          Un clic inicia la sesión con ese rol, sin completar el formulario.
        </p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {demoAccounts.map((account) => (
            <Button
              key={account.label}
              type="button"
              variant="secondary"
              size="sm"
              disabled={blocked}
              loading={pending === account.email}
              onClick={() => void signInAsDemo(account)}
            >
              {pending === account.email
                ? 'Entrando…'
                : `Entrar como ${account.label.toLowerCase()}`}
            </Button>
          ))}
        </div>
        <p className="mt-3 text-[12.5px] text-ink-3">
          También podés{' '}
          <Link
            href="/demo"
            className="font-medium text-ink-2 underline underline-offset-2 hover:text-ink"
          >
            probar el widget de chat
          </Link>{' '}
          en un sitio de ejemplo.
        </p>
      </div>
    </div>
  );
}
