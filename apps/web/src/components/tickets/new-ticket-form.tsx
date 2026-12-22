'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  type Customer,
  type TicketDetail,
  createStaffTicketSchema,
  createTicketSchema,
  ticketPriorities,
} from '@helpdesk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import { FormError } from '@/components/auth/form-error';
import { Segmented } from '@/components/auth/segmented';
import { InitialFilesField, useInitialFiles } from '@/components/chat/initial-files';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { ApiRequestError, apiFetch, isConnectionError } from '@/lib/api-client';
import { useSession } from '@/lib/auth/auth-provider';
import { applyApiError } from '@/lib/form-errors';
import { priorityLabels } from '@/lib/labels';
import { isOffline } from '@/lib/offline/connection';
import { enqueue } from '@/lib/offline/outbox';
import { useSendId } from '@/lib/offline/send-id';
import { queryKeys } from '@/lib/query-keys';
import { useFormGuard } from '@/lib/unsaved';
import { CustomerPicker, type PickedCustomer } from './customer-picker';
import { useCategories, useTeams } from './use-catalog';

type StaffIn = z.input<typeof createStaffTicketSchema>;
type StaffOut = z.output<typeof createStaffTicketSchema>;
const staffFields = [
  'customerId',
  'subject',
  'description',
  'categoryId',
  'priority',
  'teamId',
  'assigneeId',
  'channel',
] as const;

/**
 * Creates the ticket, or leaves it in the outbox (null) while there is no connection. Files cannot
 * wait there, so a ticket with files stays on the form.
 */
function useCreateTicket(files: ReturnType<typeof useInitialFiles>) {
  const sendId = useSendId();
  return async (
    values: { subject: string; description: string },
    customerName?: string,
  ): Promise<TicketDetail | null> => {
    const hasFiles = files.files.length > 0;
    const id = sendId.idFor(values);
    const queue = async () => {
      await enqueue({ id, kind: 'ticket', payload: values, customerName });
      sendId.reset();
      return null;
    };
    if (isOffline()) {
      if (!hasFiles) return queue();
      throw new ApiRequestError(
        0,
        'OFFLINE_FILES',
        'Sin conexión no se pueden enviar archivos. Quitalos, o esperá a que vuelva la conexión.',
      );
    }
    let ticket: TicketDetail;
    try {
      ticket = await apiFetch<TicketDetail>('/tickets', {
        method: 'POST',
        json: { ...values, id },
      });
    } catch (error) {
      if (isConnectionError(error) && !hasFiles) return queue();
      throw error;
    }
    await files.send(ticket.number);
    sendId.reset();
    return ticket;
  };
}

function useCreated() {
  const queryClient = useQueryClient();
  return (ticket: TicketDetail | null) => {
    if (!ticket) {
      toast('Guardamos el ticket', { description: 'Se envía al recuperar la conexión.' });
      return;
    }
    toast.success(`Creaste el ticket #${ticket.number}`);
    queryClient.setQueryData(queryKeys.ticket(ticket.number), ticket);
    void queryClient.invalidateQueries({ queryKey: queryKeys.ticketsAll });
  };
}

/** RF-09: staff register a request that arrived by phone or email. */
export function StaffNewTicketForm() {
  const { user } = useSession();
  const params = useSearchParams();
  const presetCustomerId = params.get('customerId');
  const router = useRouter();
  const categories = useCategories();
  const teams = useTeams();
  const isAgent = user?.role === 'agent';
  const [customer, setCustomer] = useState<PickedCustomer | null>(null);
  const preset = useQuery({
    queryKey: queryKeys.customer(presetCustomerId ?? ''),
    queryFn: () => apiFetch<Customer>(`/customers/${presetCustomerId}`),
    enabled: !!presetCustomerId,
  });
  const chosen = customer ?? (presetCustomerId ? (preset.data ?? null) : null);

  const form = useForm<StaffIn, unknown, StaffOut>({
    resolver: zodResolver(createStaffTicketSchema),
    defaultValues: {
      customerId: presetCustomerId ?? '',
      subject: '',
      description: '',
      categoryId: '',
      channel: 'phone',
      priority: 'medium',
      teamId: '',
      assigneeId: '',
      tagIds: [],
    },
  });
  const { errors } = form.formState;
  const teamId = useWatch({ control: form.control, name: 'teamId' });

  // Agents can only open tickets in their own teams (they would lose them otherwise).
  const teamOptions = (teams.data ?? []).filter(
    (t) => !isAgent || t.members.some((m) => m.userId === user?.id),
  );
  const members = teams.data?.find((t) => t.id === teamId)?.members.filter((m) => m.isActive) ?? [];
  const assigneeOptions = isAgent ? members.filter((m) => m.userId === user?.id) : members;

  const onCreated = useCreated();
  const files = useInitialFiles();
  const createTicket = useCreateTicket(files);
  const create = useMutation({
    mutationFn: (values: StaffOut) => createTicket(values, chosen?.fullName),
    onSuccess: onCreated,
    onError: (error) => applyApiError(error, form.setError, staffFields),
  });

  useFormGuard(form, {
    alsoDirty: files.files.length > 0,
    save: (values) => create.mutateAsync(values),
    saveLabel: 'Crear ticket',
  });

  return (
    <div className="mx-auto max-w-[760px]">
      <Link
        href="/app/inbox"
        className="mb-3 inline-flex items-center gap-1.5 text-[13px] text-ink-2 hover:text-ink"
      >
        <ArrowLeft aria-hidden className="size-3.5" strokeWidth={1.75} />
        Bandeja
      </Link>
      <PageHeader title="Nuevo ticket" />
      <p className="-mt-2 mb-4 text-[13.5px] text-ink-2">
        Para registrar una consulta que llegó por teléfono o email.
      </p>
      <form
        noValidate
        className="flex flex-col gap-4 rounded-lg bg-surface p-5 shadow-ring"
        onSubmit={form.handleSubmit((values) =>
          create.mutate(values, {
            onSuccess: (ticket) => {
              // Without a connection the browser may load the page again: nothing is unsaved.
              if (!ticket) form.reset();
              router.push(ticket ? `/app/tickets/${ticket.number}` : '/app/inbox');
            },
          }),
        )}
      >
        <Field label="Cliente" error={errors.customerId?.message}>
          {(props) => (
            <CustomerPicker
              id={props.id}
              invalid={!!props['aria-invalid']}
              describedBy={props['aria-describedby']}
              value={chosen}
              onChange={(next) => {
                setCustomer(next);
                form.setValue('customerId', next?.id ?? '', {
                  shouldDirty: true,
                  shouldValidate: !!next,
                });
                if (!next && presetCustomerId) {
                  // Leaving the preset customer: forget it.
                  window.history.replaceState(null, '', '/app/tickets/new');
                }
              }}
            />
          )}
        </Field>
        <Controller
          control={form.control}
          name="channel"
          render={({ field }) => (
            <div className="flex flex-col gap-1.5">
              <span className="text-[13px] font-[550]">Canal</span>
              <div className="max-w-[360px]">
                <Segmented
                  label="Canal"
                  value={field.value ?? 'phone'}
                  onChange={field.onChange}
                  options={[
                    { value: 'phone', label: 'Teléfono' },
                    { value: 'email', label: 'Email' },
                    { value: 'internal', label: 'Interno' },
                  ]}
                />
              </div>
            </div>
          )}
        />
        <Field label="Asunto" error={errors.subject?.message}>
          {(props) => <Input {...props} maxLength={200} {...form.register('subject')} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Categoría" optional error={errors.categoryId?.message}>
            {(props) => (
              <Select {...props} {...form.register('categoryId')}>
                <option value="">Sin categoría</option>
                {categories.data
                  ?.filter((c) => c.isActive)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </Select>
            )}
          </Field>
          <Field label="Prioridad" error={errors.priority?.message}>
            {(props) => (
              <Select {...props} {...form.register('priority')}>
                {ticketPriorities.map((p) => (
                  <option key={p} value={p}>
                    {priorityLabels[p]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field
            label="Equipo"
            optional={!isAgent}
            hint={
              isAgent ? 'Uno de tus equipos.' : 'Sin equipo queda en triage para un supervisor.'
            }
            error={errors.teamId?.message}
          >
            {(props) => (
              <Select
                {...props}
                {...form.register('teamId', {
                  onChange: () => form.setValue('assigneeId', ''),
                })}
              >
                <option value="">{isAgent ? 'Elegí un equipo' : 'Sin equipo'}</option>
                {teamOptions.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} · {t.departmentName}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Asignar a" optional error={errors.assigneeId?.message}>
            {(props) => (
              <Select {...props} disabled={!teamId} {...form.register('assigneeId')}>
                <option value="">Sin asignar</option>
                {assigneeOptions.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.userId === user?.id ? `${m.fullName} (vos)` : m.fullName}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <Field label="Descripción" error={errors.description?.message}>
          {(props) => (
            <Textarea {...props} rows={6} maxLength={10000} {...form.register('description')} />
          )}
        </Field>
        <InitialFilesField state={files} />
        <FormError message={errors.root?.server?.message} />
        <div className="flex justify-end gap-2">
          <Button asChild variant="ghost">
            <Link href="/app/inbox" data-unsaved="skip">
              Cancelar
            </Link>
          </Button>
          <Button type="submit" loading={create.isPending}>
            {create.isPending ? 'Creando…' : 'Crear ticket'}
          </Button>
        </div>
      </form>
    </div>
  );
}

type CustomerIn = z.input<typeof createTicketSchema>;
type CustomerOut = z.output<typeof createTicketSchema>;

/** RF-08: the customer writes to support from the portal (usable at 375 px). */
export function PortalNewTicketForm() {
  const router = useRouter();
  const categories = useCategories();
  const form = useForm<CustomerIn, unknown, CustomerOut>({
    resolver: zodResolver(createTicketSchema),
    defaultValues: { subject: '', description: '', categoryId: '' },
  });
  const { errors } = form.formState;
  const onCreated = useCreated();
  const files = useInitialFiles();
  const createTicket = useCreateTicket(files);
  const create = useMutation({
    mutationFn: (values: CustomerOut) => createTicket(values),
    onSuccess: onCreated,
    onError: (error) =>
      applyApiError(error, form.setError, ['subject', 'description', 'categoryId']),
  });

  useFormGuard(form, {
    alsoDirty: files.files.length > 0,
    save: (values) => create.mutateAsync(values),
    saveLabel: 'Enviar ticket',
  });

  return (
    <div className="mx-auto max-w-[640px]">
      <PageHeader title="Nuevo ticket" />
      <p className="-mt-2 mb-4 text-[13.5px] text-ink-2">
        Contanos qué pasa y te respondemos por acá. Vas a ver el estado en «Mis tickets».
      </p>
      <form
        noValidate
        className="flex flex-col gap-4 rounded-lg bg-surface p-5 shadow-ring"
        onSubmit={form.handleSubmit((values) =>
          create.mutate(values, {
            onSuccess: (ticket) => {
              // Without a connection the browser may load the page again: nothing is unsaved.
              if (!ticket) form.reset();
              router.push(ticket ? `/portal/tickets/${ticket.number}` : '/portal/tickets');
            },
          }),
        )}
      >
        <Field
          label="Asunto"
          hint="Una frase corta, por ejemplo «No puedo iniciar sesión»."
          error={errors.subject?.message}
        >
          {(props) => <Input {...props} maxLength={200} {...form.register('subject')} />}
        </Field>
        <Field label="Tema" optional error={errors.categoryId?.message}>
          {(props) => (
            <Select {...props} {...form.register('categoryId')}>
              <option value="">No sé / Otro</option>
              {categories.data?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field
          label="Descripción"
          hint="Qué intentabas hacer, qué pasó y desde cuándo."
          error={errors.description?.message}
        >
          {(props) => (
            <Textarea {...props} rows={7} maxLength={10000} {...form.register('description')} />
          )}
        </Field>
        <InitialFilesField state={files} />
        <FormError message={errors.root?.server?.message} />
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button asChild variant="ghost">
            <Link href="/portal/tickets" data-unsaved="skip">
              Cancelar
            </Link>
          </Button>
          <Button type="submit" loading={create.isPending}>
            {create.isPending ? 'Enviando…' : 'Enviar ticket'}
          </Button>
        </div>
      </form>
    </div>
  );
}
