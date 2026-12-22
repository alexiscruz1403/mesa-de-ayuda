'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { type User, fullNameSchema, staffRoleSchema, staffRoles } from '@helpdesk/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { FormError } from '@/components/auth/form-error';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select } from '@/components/ui/field';
import { apiFetch } from '@/lib/api-client';
import { useSession } from '@/lib/auth/auth-provider';
import { applyApiError } from '@/lib/form-errors';
import { roleLabels } from '@/lib/labels';
import { queryKeys } from '@/lib/query-keys';
import { useFormGuard } from '@/lib/unsaved';

const schema = z.object({
  fullName: fullNameSchema,
  role: staffRoleSchema,
  maxActiveTickets: z.coerce
    .number()
    .int('Usá un número entero')
    .min(1, 'Tiene que ser al menos 1')
    .max(200, 'Como máximo 200'),
});
type FormIn = z.input<typeof schema>;
type FormOut = z.output<typeof schema>;

export function EditUserDialog({ user, onClose }: { user: User | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const { user: me } = useSession();
  const form = useForm<FormIn, unknown, FormOut>({ resolver: zodResolver(schema) });
  const { errors } = form.formState;

  useEffect(() => {
    if (user) {
      form.reset({
        fullName: user.fullName,
        role: user.role,
        maxActiveTickets: user.maxActiveTickets,
      });
    }
  }, [user, form]);

  const save = useMutation({
    mutationFn: (values: FormOut) =>
      apiFetch<User>(`/users/${user!.id}`, { method: 'PATCH', json: values }),
    onSuccess: (updated) => {
      toast.success(`Guardamos los cambios de ${updated.fullName}`);
      void queryClient.invalidateQueries({ queryKey: queryKeys.usersAll });
      void queryClient.invalidateQueries({ queryKey: queryKeys.teams });
      onClose();
    },
    onError: (error) =>
      applyApiError(error, form.setError, ['fullName', 'role', 'maxActiveTickets']),
  });

  const leave = useFormGuard(form, {
    active: user !== null,
    save: (values) => save.mutateAsync(values),
    onDiscard: onClose,
  });

  const isMe = user?.id === me?.id;

  return (
    <Dialog
      open={user !== null}
      onOpenChange={(open) => !open && leave(onClose)}
      title="Editar usuario"
      description={user?.email}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="edit-user" loading={save.isPending}>
            {save.isPending ? 'Guardando…' : 'Guardar'}
          </Button>
        </>
      }
    >
      <form
        id="edit-user"
        noValidate
        className="flex flex-col gap-4"
        onSubmit={form.handleSubmit((v) => save.mutate(v))}
      >
        <Field label="Nombre y apellido" error={errors.fullName?.message}>
          {(props) => <Input {...props} {...form.register('fullName')} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Rol"
            hint={isMe ? 'No podés cambiar tu propio rol.' : undefined}
            error={errors.role?.message}
          >
            {(props) => (
              <Select disabled={isMe} {...props} {...form.register('role')}>
                {staffRoles.map((role) => (
                  <option key={role} value={role}>
                    {roleLabels[role]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Tickets activos (máx.)" error={errors.maxActiveTickets?.message}>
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
        <FormError message={form.formState.errors.root?.server?.message} />
      </form>
    </Dialog>
  );
}
