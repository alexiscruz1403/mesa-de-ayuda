'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  type Department,
  type Team,
  assignStrategies,
  assignStrategySchema,
} from '@helpdesk/shared';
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
import { applyApiError } from '@/lib/form-errors';
import { strategyLabels } from '@/lib/labels';
import { queryKeys } from '@/lib/query-keys';
import { useFormGuard } from '@/lib/unsaved';

const schema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Usá al menos 2 caracteres')
    .max(100, 'Usá como máximo 100 caracteres'),
  assignStrategy: assignStrategySchema,
});
type FormValues = z.infer<typeof schema>;

export function TeamDialog({
  open,
  onOpenChange,
  department,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  department: Department;
}) {
  const queryClient = useQueryClient();
  const form = useForm<FormValues>({ resolver: zodResolver(schema) });
  const { errors } = form.formState;

  useEffect(() => {
    if (open) {
      form.reset({ name: '', assignStrategy: 'round_robin' });
    }
  }, [open, form]);

  const create = useMutation({
    mutationFn: (values: FormValues) =>
      apiFetch<Team>('/teams', {
        method: 'POST',
        json: { ...values, departmentId: department.id },
      }),
    onSuccess: (team) => {
      toast.success(`Creamos el equipo ${team.name}`);
      void queryClient.invalidateQueries({ queryKey: queryKeys.teams });
      void queryClient.invalidateQueries({ queryKey: queryKeys.departments });
      onOpenChange(false);
    },
    onError: (error) => applyApiError(error, form.setError, ['name', 'assignStrategy']),
  });

  const leave = useFormGuard(form, {
    active: open,
    save: (values) => create.mutateAsync(values),
    onDiscard: () => onOpenChange(false),
    saveLabel: 'Crear equipo',
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next ? onOpenChange(true) : leave(() => onOpenChange(false)))}
      title="Nuevo equipo"
      description={`En ${department.name}.`}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" form="team-form" loading={create.isPending}>
            {create.isPending ? 'Creando…' : 'Crear equipo'}
          </Button>
        </>
      }
    >
      <form
        id="team-form"
        noValidate
        className="flex flex-col gap-4"
        onSubmit={form.handleSubmit((v) => create.mutate(v))}
      >
        <Field label="Nombre" error={errors.name?.message}>
          {(props) => (
            <Input autoFocus placeholder="Nivel 1" {...props} {...form.register('name')} />
          )}
        </Field>
        <Field
          label="Asignación automática"
          hint="Cómo se reparten los tickets nuevos entre los miembros en línea."
          error={errors.assignStrategy?.message}
        >
          {(props) => (
            <Select {...props} {...form.register('assignStrategy')}>
              {assignStrategies.map((s) => (
                <option key={s} value={s}>
                  {strategyLabels[s]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <FormError message={form.formState.errors.root?.server?.message} />
      </form>
    </Dialog>
  );
}
