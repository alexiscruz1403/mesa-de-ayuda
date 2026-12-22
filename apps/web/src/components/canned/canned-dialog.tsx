'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  type CannedResponse,
  cannedVariables,
  createCannedResponseSchema,
  renderCannedResponse,
} from '@helpdesk/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import { FormError } from '@/components/auth/form-error';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Checkbox, Field, Input, Textarea } from '@/components/ui/field';
import { apiFetch } from '@/lib/api-client';
import { useSession } from '@/lib/auth/auth-provider';
import { applyApiError } from '@/lib/form-errors';
import { queryKeys } from '@/lib/query-keys';
import { useFormGuard } from '@/lib/unsaved';
import { previewContext } from './use-canned';

type In = z.input<typeof createCannedResponseSchema>;
type Out = z.output<typeof createCannedResponseSchema>;

export function CannedDialog({
  open,
  response,
  onOpenChange,
}: {
  open: boolean;
  response: CannedResponse | null;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const { user, can } = useSession();
  const canShare = can('canned:manage:shared');
  const form = useForm<In, unknown, Out>({ resolver: zodResolver(createCannedResponseSchema) });
  const { errors } = form.formState;
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);
  const body = useWatch({ control: form.control, name: 'body' }) ?? '';

  useEffect(() => {
    if (open) {
      form.reset({
        title: response?.title ?? '',
        body: response?.body ?? '',
        shared: response?.shared ?? false,
      });
    }
  }, [open, response, form]);

  const save = useMutation({
    mutationFn: (values: Out) =>
      response
        ? apiFetch<CannedResponse>(`/canned-responses/${response.id}`, {
            method: 'PATCH',
            json: values,
          })
        : apiFetch<CannedResponse>('/canned-responses', { method: 'POST', json: values }),
    onSuccess: (saved) => {
      toast.success(response ? 'Respuesta actualizada' : `Creamos «${saved.title}»`);
      void queryClient.invalidateQueries({ queryKey: queryKeys.cannedResponses });
      onOpenChange(false);
    },
    onError: (error) => applyApiError(error, form.setError, ['title', 'body', 'shared']),
  });

  /** Puts `{{key}}` where the cursor is and leaves the cursor after it. */
  function insertVariable(key: string) {
    const el = bodyRef.current;
    const token = `{{${key}}}`;
    const start = el?.selectionStart ?? body.length;
    const end = el?.selectionEnd ?? body.length;
    form.setValue('body', body.slice(0, start) + token + body.slice(end), {
      shouldDirty: true,
      shouldValidate: !!errors.body,
    });
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + token.length, start + token.length);
    });
  }

  const { ref: registerBodyRef, ...bodyField } = form.register('body');
  const preview = renderCannedResponse(body, previewContext(user?.fullName ?? 'Vos'));

  const leave = useFormGuard(form, {
    active: open,
    save: (values) => save.mutateAsync(values),
    onDiscard: () => onOpenChange(false),
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next ? onOpenChange(true) : leave(() => onOpenChange(false)))}
      size="lg"
      title={response ? 'Editar respuesta' : 'Nueva respuesta'}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" form="canned-form" loading={save.isPending}>
            {save.isPending ? 'Guardando…' : 'Guardar'}
          </Button>
        </>
      }
    >
      <form
        id="canned-form"
        noValidate
        className="flex flex-col gap-4"
        onSubmit={form.handleSubmit((v) => save.mutate(v))}
      >
        <Field
          label="Título"
          hint="Lo buscás por este nombre al responder."
          error={errors.title?.message}
        >
          {(props) => (
            <Input
              autoFocus
              placeholder="Pedido de datos de facturación"
              {...props}
              {...form.register('title')}
            />
          )}
        </Field>
        <Field label="Texto" error={errors.body?.message}>
          {(props) => (
            <Textarea
              rows={7}
              placeholder="Hola {{customer.firstName}}, gracias por escribirnos…"
              {...props}
              {...bodyField}
              ref={(el) => {
                registerBodyRef(el);
                bodyRef.current = el;
              }}
            />
          )}
        </Field>
        <div>
          <p className="mb-1.5 text-[12.5px] text-ink-3">
            Variables: se reemplazan con los datos del ticket al insertarla.
          </p>
          <div className="flex flex-wrap gap-1.5">
            {cannedVariables.map((v) => (
              <button
                key={v.key}
                type="button"
                title={v.label}
                onClick={() => insertVariable(v.key)}
                className="h-[26px] rounded-full bg-surface-3 px-2.5 font-mono text-[12px] text-ink-2 transition-colors duration-100 hover:bg-hover hover:text-ink focus-visible:shadow-focus focus-visible:outline-none"
              >
                {`{{${v.key}}}`}
              </button>
            ))}
          </div>
        </div>
        {body.trim() ? (
          <div className="rounded-md bg-surface-2 px-3.5 py-3">
            <p className="mb-1 text-[12px] font-medium tracking-[0.02em] text-ink-3 uppercase">
              Vista previa
            </p>
            <p className="text-[13.5px] whitespace-pre-wrap">{preview}</p>
          </div>
        ) : null}
        {canShare ? (
          <Checkbox
            label="Compartida con todo el equipo"
            hint="Si no, solo vos la ves en el editor."
            {...form.register('shared')}
          />
        ) : null}
        <FormError message={errors.root?.server?.message} />
      </form>
    </Dialog>
  );
}
