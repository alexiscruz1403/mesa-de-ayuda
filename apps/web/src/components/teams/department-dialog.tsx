'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { type Department, createDepartmentSchema } from '@helpdesk/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import { FormError } from '@/components/auth/form-error';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Textarea } from '@/components/ui/field';
import { apiFetch } from '@/lib/api-client';
import { applyApiError } from '@/lib/form-errors';
import { queryKeys } from '@/lib/query-keys';
import { useFormGuard } from '@/lib/unsaved';

type FormIn = z.input<typeof createDepartmentSchema>;
type FormOut = z.output<typeof createDepartmentSchema>;

interface Props {
  open: boolean;
  department: Department | null;
  onOpenChange: (open: boolean) => void;
  onSaved: (department: Department) => void;
}

export function DepartmentDialog({ open, department, onOpenChange, onSaved }: Props) {
  const queryClient = useQueryClient();
  const form = useForm<FormIn, unknown, FormOut>({ resolver: zodResolver(createDepartmentSchema) });
  const { errors } = form.formState;

  useEffect(() => {
    if (open) {
      form.reset({ name: department?.name ?? '', description: department?.description ?? '' });
    }
  }, [open, department, form]);

  const save = useMutation({
    mutationFn: (values: FormOut) =>
      department
        ? apiFetch<Department>(`/departments/${department.id}`, { method: 'PATCH', json: values })
        : apiFetch<Department>('/departments', { method: 'POST', json: values }),
    onSuccess: (saved) => {
      toast.success(department ? 'Departamento actualizado' : `Creamos ${saved.name}`);
      void queryClient.invalidateQueries({ queryKey: queryKeys.departments });
      void queryClient.invalidateQueries({ queryKey: queryKeys.teams });
      onSaved(saved);
      onOpenChange(false);
    },
    onError: (error) => applyApiError(error, form.setError, ['name', 'description']),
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
      title={department ? 'Editar departamento' : 'Nuevo departamento'}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" form="department-form" loading={save.isPending}>
            {save.isPending ? 'Guardando…' : 'Guardar'}
          </Button>
        </>
      }
    >
      <form
        id="department-form"
        noValidate
        className="flex flex-col gap-4"
        onSubmit={form.handleSubmit((v) => save.mutate(v))}
      >
        <Field label="Nombre" error={errors.name?.message}>
          {(props) => (
            <Input autoFocus placeholder="Soporte técnico" {...props} {...form.register('name')} />
          )}
        </Field>
        <Field label="Descripción" optional error={errors.description?.message}>
          {(props) => <Textarea rows={3} {...props} {...form.register('description')} />}
        </Field>
        <FormError message={form.formState.errors.root?.server?.message} />
      </form>
    </Dialog>
  );
}
