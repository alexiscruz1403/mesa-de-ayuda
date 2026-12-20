'use client';

import type { createCustomerSchema } from '@helpdesk/shared';
import type { UseFormReturn } from 'react-hook-form';
import type { z } from 'zod';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { useCompanyOptions } from './use-companies';

export type CustomerFormIn = z.input<typeof createCustomerSchema>;
export type CustomerFormOut = z.output<typeof createCustomerSchema>;
export const customerFields = ['fullName', 'email', 'phone', 'companyId', 'notes'] as const;

/** Fields shared by "new customer" and the customer detail. */
export function CustomerFormFields({
  form,
  autoFocus,
}: {
  form: UseFormReturn<CustomerFormIn, unknown, CustomerFormOut>;
  autoFocus?: boolean;
}) {
  const companies = useCompanyOptions();
  const { errors } = form.formState;
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nombre y apellido" error={errors.fullName?.message}>
          {(props) => <Input autoFocus={autoFocus} {...props} {...form.register('fullName')} />}
        </Field>
        <Field label="Email" error={errors.email?.message}>
          {(props) => <Input type="email" {...props} {...form.register('email')} />}
        </Field>
        <Field label="Teléfono" optional error={errors.phone?.message}>
          {(props) => <Input type="tel" {...props} {...form.register('phone')} />}
        </Field>
        <Field label="Empresa" optional error={errors.companyId?.message}>
          {(props) => (
            <Select {...props} {...form.register('companyId')}>
              <option value="">Sin empresa</option>
              {companies.data?.map((company) => (
                <option key={company.id} value={company.id}>
                  {company.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <Field
        label="Notas internas"
        optional
        hint="Solo las ve el personal."
        error={errors.notes?.message}
      >
        {(props) => <Textarea rows={4} {...props} {...form.register('notes')} />}
      </Field>
    </>
  );
}
