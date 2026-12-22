'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { type CreateUserResponse, createUserSchema, staffRoles } from '@helpdesk/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, MailCheck, MailWarning } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { FormError } from '@/components/auth/form-error';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select } from '@/components/ui/field';
import { apiFetch } from '@/lib/api-client';
import { applyApiError } from '@/lib/form-errors';
import { roleLabels } from '@/lib/labels';
import { queryKeys } from '@/lib/query-keys';
import { useFormGuard } from '@/lib/unsaved';

type FormIn = z.input<typeof createUserSchema>;
type FormOut = z.output<typeof createUserSchema>;

const defaults: FormIn = { email: '', fullName: '', role: 'agent', maxActiveTickets: 10 };

/** RF-02: creates a staff account. The temporary password is shown here once. */
export function InviteUserDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [created, setCreated] = useState<CreateUserResponse | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const form = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(createUserSchema),
    defaultValues: defaults,
  });
  const { errors } = form.formState;

  const create = useMutation({
    mutationFn: (values: FormOut) =>
      apiFetch<CreateUserResponse>('/users', { method: 'POST', json: values }),
    onSuccess: (response) => {
      setCreated(response);
      void queryClient.invalidateQueries({ queryKey: queryKeys.usersAll });
    },
    onError: (error) =>
      setFormError(
        applyApiError(error, form.setError, ['email', 'fullName', 'role', 'maxActiveTickets']),
      ),
  });

  function close(next: boolean) {
    if (next) return;
    onOpenChange(false);
    // Reset after the exit animation.
    setTimeout(() => {
      setCreated(null);
      setFormError(null);
      setCopied(false);
      form.reset(defaults);
    }, 200);
  }

  const leave = useFormGuard(form, {
    active: open && !created,
    // It stays here: the temporary password is only shown now.
    save: async (values) => {
      setFormError(null);
      await create.mutateAsync(values);
      return false;
    },
    onDiscard: () => close(false),
    saveLabel: 'Crear usuario',
  });

  async function copy() {
    if (!created) return;
    await navigator.clipboard.writeText(created.temporaryPassword);
    setCopied(true);
  }

  if (created) {
    return (
      <Dialog
        open={open}
        onOpenChange={close}
        title="Usuario creado"
        description={`${created.user.fullName} ya puede entrar a la consola.`}
        footer={<Button onClick={() => close(false)}>Listo</Button>}
      >
        <div className="flex flex-col gap-4">
          <div className="rounded-lg bg-surface-2 p-4 shadow-ring">
            <p className="text-[13px] font-[550]">Contraseña temporal</p>
            <div className="mt-2 flex items-center gap-2">
              <code className="flex-1 rounded-md bg-surface px-3 py-2 font-mono text-[14px] tracking-wide shadow-control select-all">
                {created.temporaryPassword}
              </code>
              <Button variant="secondary" onClick={() => void copy()}>
                {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
                {copied ? 'Copiada' : 'Copiar'}
              </Button>
            </div>
            <p className="mt-2 text-[12.5px] text-ink-3">
              Solo se muestra esta vez. Compartila por un canal seguro.
            </p>
          </div>
          {created.invitationSent ? (
            <p className="flex items-start gap-2 text-[13px] text-ink-2">
              <MailCheck
                aria-hidden
                className="mt-0.5 size-4 shrink-0 text-ok"
                strokeWidth={1.75}
              />
              También le enviamos a {created.user.email} un enlace para elegir su propia contraseña
              (vence en 72 horas).
            </p>
          ) : (
            <p className="flex items-start gap-2 text-[13px] text-warn-ink">
              <MailWarning aria-hidden className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} />
              No pudimos enviar el email de invitación. Compartile la contraseña temporal.
            </p>
          )}
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => leave(() => close(next))}
      title="Invitar usuario"
      description="Le creamos una cuenta con una contraseña temporal y le enviamos un enlace para elegir la suya."
      footer={
        <>
          <Button variant="secondary" onClick={() => close(false)}>
            Cancelar
          </Button>
          <Button type="submit" form="invite-user" loading={create.isPending}>
            {create.isPending ? 'Creando…' : 'Crear usuario'}
          </Button>
        </>
      }
    >
      <form
        id="invite-user"
        noValidate
        className="flex flex-col gap-4"
        onSubmit={form.handleSubmit((values) => {
          setFormError(null);
          create.mutate(values);
        })}
      >
        <Field label="Nombre y apellido" error={errors.fullName?.message}>
          {(props) => <Input autoFocus {...props} {...form.register('fullName')} />}
        </Field>
        <Field label="Email" error={errors.email?.message}>
          {(props) => <Input type="email" {...props} {...form.register('email')} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Rol" error={errors.role?.message}>
            {(props) => (
              <Select {...props} {...form.register('role')}>
                {staffRoles.map((role) => (
                  <option key={role} value={role}>
                    {roleLabels[role]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field
            label="Tickets activos (máx.)"
            hint="Tope para la asignación automática."
            error={errors.maxActiveTickets?.message}
          >
            {(props) => (
              <Input
                type="number"
                min={1}
                max={200}
                {...props}
                {...form.register('maxActiveTickets')}
              />
            )}
          </Field>
        </div>
        <FormError message={formError} />
      </form>
    </Dialog>
  );
}
