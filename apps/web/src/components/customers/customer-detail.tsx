'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { type Customer, createCustomerSchema } from '@helpdesk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { FormError } from '@/components/auth/form-error';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { NotSaved, QueryError } from '@/components/query-state';
import { FormSkeleton } from '@/components/skeletons';
import { CustomerTickets } from '@/components/tickets/customer-tickets';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { RefreshButton } from '@/components/ui/refresh-button';
import { apiFetch } from '@/lib/api-client';
import { useSession } from '@/lib/auth/auth-provider';
import { errorMessage } from '@/lib/errors';
import { applyApiError } from '@/lib/form-errors';
import { formatDate } from '@/lib/labels';
import { queryKeys } from '@/lib/query-keys';
import { useFormGuard } from '@/lib/unsaved';
import {
  type CustomerFormIn,
  type CustomerFormOut,
  CustomerFormFields,
  customerFields,
} from './customer-form-fields';

function toForm(customer: Customer): CustomerFormIn {
  return {
    fullName: customer.fullName,
    email: customer.email,
    phone: customer.phone ?? '',
    companyId: customer.company?.id ?? '',
    notes: customer.notes ?? '',
  };
}

/** RF-07: customer card with contact data, internal notes and (stage 2) ticket history. */
export function CustomerDetail({ id }: { id: string }) {
  const query = useQuery({
    queryKey: queryKeys.customer(id),
    queryFn: () => apiFetch<Customer>(`/customers/${id}`),
  });

  return (
    <div className="mx-auto max-w-[880px]">
      <div className="mb-2 flex items-center gap-1">
        <Link
          href="/app/customers"
          className="inline-flex items-center gap-1.5 text-[13px] text-ink-2 hover:text-ink"
        >
          <ArrowLeft aria-hidden className="size-3.5" strokeWidth={1.75} />
          Clientes
        </Link>
        <RefreshButton
          keys={[queryKeys.customer(id), queryKeys.ticketsAll, queryKeys.companiesAll]}
        />
      </div>
      {query.isPending && query.isPaused ? (
        <NotSaved />
      ) : query.isPending ? (
        <FormSkeleton title sections={[5]} />
      ) : query.isError ? (
        <div className="rounded-lg bg-surface shadow-ring">
          <QueryError error={query.error} onRetry={() => void query.refetch()} />
        </div>
      ) : (
        <CustomerCard customer={query.data} />
      )}
    </div>
  );
}

function CustomerCard({ customer }: { customer: Customer }) {
  const router = useRouter();
  const { can } = useSession();
  const queryClient = useQueryClient();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const form = useForm<CustomerFormIn, unknown, CustomerFormOut>({
    resolver: zodResolver(createCustomerSchema),
    defaultValues: toForm(customer),
  });

  // Newer data from the server never replaces what the person is editing.
  useEffect(() => {
    form.reset(toForm(customer), { keepDirty: true, keepDirtyValues: true });
  }, [customer, form]);

  const save = useMutation({
    mutationFn: (values: CustomerFormOut) =>
      apiFetch<Customer>(`/customers/${customer.id}`, { method: 'PATCH', json: values }),
    onSuccess: (updated) => {
      toast.success('Guardamos los cambios');
      form.reset(toForm(updated));
      queryClient.setQueryData(queryKeys.customer(customer.id), updated);
      void queryClient.invalidateQueries({ queryKey: queryKeys.customersAll });
      void queryClient.invalidateQueries({ queryKey: queryKeys.companiesAll });
    },
    onError: (error) => applyApiError(error, form.setError, customerFields),
  });

  useFormGuard(form, { save: (values) => save.mutateAsync(values) });

  const remove = useMutation({
    mutationFn: () => apiFetch(`/customers/${customer.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Cliente dado de baja');
      void queryClient.invalidateQueries({ queryKey: queryKeys.customersAll });
      router.replace('/app/customers');
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  return (
    <>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[20px] font-semibold tracking-[-0.025em]">{customer.fullName}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-ink-2">
            {customer.company ? <span>{customer.company.name}</span> : null}
            <Badge tone={customer.hasAccount ? 'ok' : 'neutral'}>
              {customer.hasAccount ? 'Con cuenta en el portal' : 'Sin cuenta en el portal'}
            </Badge>
            <span className="text-ink-3">Cliente desde {formatDate(customer.createdAt)}</span>
          </p>
        </div>
        {can('customers:delete') ? (
          <Button variant="ghost" onClick={() => setConfirmDelete(true)}>
            <Trash2 aria-hidden />
            Dar de baja
          </Button>
        ) : null}
      </div>

      <section className="rounded-lg bg-surface shadow-ring">
        <form
          noValidate
          className="flex flex-col gap-4 p-5"
          onSubmit={form.handleSubmit((values) => {
            save.mutate(values);
          })}
        >
          <h2 className="text-[15px] font-semibold">Datos de contacto</h2>
          <CustomerFormFields form={form} />
          <FormError message={form.formState.errors.root?.server?.message} />
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={!form.formState.isDirty || save.isPending}
              onClick={() => form.reset()}
            >
              Descartar cambios
            </Button>
            <Button type="submit" disabled={!form.formState.isDirty} loading={save.isPending}>
              {save.isPending ? 'Guardando…' : 'Guardar'}
            </Button>
          </div>
        </form>
      </section>

      <CustomerTickets customerId={customer.id} />

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`¿Dar de baja a ${customer.fullName}?`}
        description="Deja de aparecer en la lista y no puede entrar al portal. Su historial se conserva."
        confirmLabel="Dar de baja"
        pendingLabel="Dando de baja…"
        pending={remove.isPending}
        onConfirm={() => remove.mutate()}
      />
    </>
  );
}
