'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { type Customer, createCustomerSchema } from '@helpdesk/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { FormError } from '@/components/auth/form-error';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { apiFetch } from '@/lib/api-client';
import { applyApiError } from '@/lib/form-errors';
import { queryKeys } from '@/lib/query-keys';
import { useFormGuard } from '@/lib/unsaved';
import {
  type CustomerFormIn,
  type CustomerFormOut,
  CustomerFormFields,
  customerFields,
} from './customer-form-fields';

const empty: CustomerFormIn = { fullName: '', email: '', phone: '', companyId: '', notes: '' };

/** RF-05: staff create customers (phone or email requests) without a portal account. */
export function CustomerDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const form = useForm<CustomerFormIn, unknown, CustomerFormOut>({
    resolver: zodResolver(createCustomerSchema),
    defaultValues: empty,
  });

  useEffect(() => {
    if (open) {
      form.reset(empty);
    }
  }, [open, form]);

  const create = useMutation({
    mutationFn: (values: CustomerFormOut) =>
      apiFetch<Customer>('/customers', { method: 'POST', json: values }),
    onSuccess: (customer) => {
      toast.success(`Creamos la ficha de ${customer.fullName}`);
      void queryClient.invalidateQueries({ queryKey: queryKeys.customersAll });
      void queryClient.invalidateQueries({ queryKey: queryKeys.companiesAll });
      onOpenChange(false);
    },
    onError: (error) => applyApiError(error, form.setError, customerFields),
  });

  const leave = useFormGuard(form, {
    active: open,
    save: (values) => create.mutateAsync(values),
    onDiscard: () => onOpenChange(false),
    saveLabel: 'Crear cliente',
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next ? onOpenChange(true) : leave(() => onOpenChange(false)))}
      title="Nuevo cliente"
      description="Para registrar consultas por teléfono o email. Si después se registra en el portal, se usa esta misma ficha."
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" form="customer-form" loading={create.isPending}>
            {create.isPending ? 'Creando…' : 'Crear cliente'}
          </Button>
        </>
      }
    >
      <form
        id="customer-form"
        noValidate
        className="flex flex-col gap-4"
        onSubmit={form.handleSubmit((values) => {
          create.mutate(values, {
            onSuccess: (customer) => router.push(`/app/customers/${customer.id}`),
          });
        })}
      >
        <CustomerFormFields form={form} autoFocus />
        <FormError message={form.formState.errors.root?.server?.message} />
      </form>
    </Dialog>
  );
}
