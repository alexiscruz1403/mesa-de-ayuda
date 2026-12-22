'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  type Category,
  type Department,
  type Tag,
  createCategorySchema,
  createTagSchema,
} from '@helpdesk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { useEffect } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import { FormError } from '@/components/auth/form-error';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select } from '@/components/ui/field';
import { apiFetch } from '@/lib/api-client';
import { applyApiError } from '@/lib/form-errors';
import { queryKeys } from '@/lib/query-keys';
import { useFormGuard } from '@/lib/unsaved';
import { cn } from '@/lib/utils';

type CategoryIn = z.input<typeof createCategorySchema>;
type CategoryOut = z.output<typeof createCategorySchema>;

export function CategoryDialog({
  open,
  category,
  onOpenChange,
}: {
  open: boolean;
  category: Category | null;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const departments = useQuery({
    queryKey: queryKeys.departments,
    queryFn: () => apiFetch<Department[]>('/departments'),
    enabled: open,
  });
  const form = useForm<CategoryIn, unknown, CategoryOut>({
    resolver: zodResolver(createCategorySchema),
  });
  const { errors } = form.formState;

  useEffect(() => {
    if (open) {
      form.reset({
        name: category?.name ?? '',
        defaultDepartmentId: category?.defaultDepartment?.id ?? '',
      });
    }
  }, [open, category, form]);

  const save = useMutation({
    mutationFn: (values: CategoryOut) =>
      category
        ? apiFetch<Category>(`/categories/${category.id}`, { method: 'PATCH', json: values })
        : apiFetch<Category>('/categories', { method: 'POST', json: values }),
    onSuccess: (saved) => {
      toast.success(category ? 'Categoría actualizada' : `Creamos la categoría ${saved.name}`);
      void queryClient.invalidateQueries({ queryKey: queryKeys.categories });
      onOpenChange(false);
    },
    onError: (error) => applyApiError(error, form.setError, ['name', 'defaultDepartmentId']),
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
      title={category ? 'Editar categoría' : 'Nueva categoría'}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" form="category-form" loading={save.isPending}>
            {save.isPending ? 'Guardando…' : 'Guardar'}
          </Button>
        </>
      }
    >
      <form
        id="category-form"
        noValidate
        className="flex flex-col gap-4"
        onSubmit={form.handleSubmit((v) => save.mutate(v))}
      >
        <Field label="Nombre" error={errors.name?.message}>
          {(props) => (
            <Input autoFocus placeholder="Facturación" {...props} {...form.register('name')} />
          )}
        </Field>
        <Field
          label="Departamento por defecto"
          optional
          hint="Los tickets nuevos de esta categoría quedan en ese departamento."
          error={errors.defaultDepartmentId?.message}
        >
          {(props) => (
            <Select {...props} {...form.register('defaultDepartmentId')}>
              <option value="">Ninguno</option>
              {departments.data?.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <FormError message={errors.root?.server?.message} />
      </form>
    </Dialog>
  );
}

/** Muted swatches that read on light and dark surfaces. */
const swatches = [
  '#71717A',
  '#EF4444',
  '#F59E0B',
  '#10B981',
  '#06B6D4',
  '#3B82F6',
  '#8B5CF6',
  '#EC4899',
];

type TagIn = z.input<typeof createTagSchema>;
type TagOut = z.output<typeof createTagSchema>;

export function TagDialog({
  open,
  tag,
  onOpenChange,
}: {
  open: boolean;
  tag: Tag | null;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const form = useForm<TagIn, unknown, TagOut>({ resolver: zodResolver(createTagSchema) });
  const { errors } = form.formState;

  useEffect(() => {
    if (open) form.reset({ name: tag?.name ?? '', color: tag?.color ?? swatches[0] });
  }, [open, tag, form]);

  const save = useMutation({
    mutationFn: (values: TagOut) =>
      tag
        ? apiFetch<Tag>(`/tags/${tag.id}`, { method: 'PATCH', json: values })
        : apiFetch<Tag>('/tags', { method: 'POST', json: values }),
    onSuccess: (saved) => {
      toast.success(tag ? 'Etiqueta actualizada' : `Creamos la etiqueta ${saved.name}`);
      void queryClient.invalidateQueries({ queryKey: queryKeys.tags });
      // Tickets show the tag name and color.
      void queryClient.invalidateQueries({ queryKey: queryKeys.ticketsAll });
      onOpenChange(false);
    },
    onError: (error) => applyApiError(error, form.setError, ['name', 'color']),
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
      title={tag ? 'Editar etiqueta' : 'Nueva etiqueta'}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" form="tag-form" loading={save.isPending}>
            {save.isPending ? 'Guardando…' : 'Guardar'}
          </Button>
        </>
      }
    >
      <form
        id="tag-form"
        noValidate
        className="flex flex-col gap-4"
        onSubmit={form.handleSubmit((v) => save.mutate(v))}
      >
        <Field label="Nombre" error={errors.name?.message}>
          {(props) => (
            <Input
              autoFocus
              placeholder="Urgente"
              maxLength={50}
              {...props}
              {...form.register('name')}
            />
          )}
        </Field>
        <Controller
          control={form.control}
          name="color"
          render={({ field }) => (
            <Field label="Color" error={errors.color?.message}>
              {(props) => (
                <div className="flex flex-wrap items-center gap-2">
                  {swatches.map((color) => {
                    const selected = field.value?.toUpperCase() === color;
                    return (
                      <button
                        key={color}
                        type="button"
                        aria-label={`Color ${color}`}
                        aria-pressed={selected}
                        onClick={() => field.onChange(color)}
                        className={cn(
                          'grid size-7 place-items-center rounded-full shadow-ring',
                          selected && 'ring-2 ring-ring ring-offset-2 ring-offset-surface',
                        )}
                        style={{ backgroundColor: color }}
                      >
                        {selected ? <Check aria-hidden className="size-3.5 text-white" /> : null}
                      </button>
                    );
                  })}
                  <Input
                    {...props}
                    className="h-[30px] w-[110px] font-mono text-[12.5px]"
                    value={field.value ?? ''}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    maxLength={7}
                  />
                </div>
              )}
            </Field>
          )}
        />
        <FormError message={errors.root?.server?.message} />
      </form>
    </Dialog>
  );
}
