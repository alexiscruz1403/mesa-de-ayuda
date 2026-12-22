'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { type Company, type Page, createCompanySchema } from '@helpdesk/shared';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Building2, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import { FormError } from '@/components/auth/form-error';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { NoResults, NotSaved, QueryError } from '@/components/query-state';
import { RowsSkeleton } from '@/components/skeletons';
import { SearchInput } from '@/components/search-input';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Textarea } from '@/components/ui/field';
import { CardList, ListCard } from '@/components/ui/card-list';
import { Table, TableFooter, Td, Th, Tr } from '@/components/ui/table';
import { apiFetch } from '@/lib/api-client';
import { useSession } from '@/lib/auth/auth-provider';
import { errorMessage } from '@/lib/errors';
import { applyApiError } from '@/lib/form-errors';
import { qs } from '@/lib/query-string';
import { queryKeys } from '@/lib/query-keys';
import { useFormGuard } from '@/lib/unsaved';
import { useDebounced } from '@/lib/use-debounced';

type FormIn = z.input<typeof createCompanySchema>;
type FormOut = z.output<typeof createCompanySchema>;

/** RF-06: companies group customers. */
export function CompaniesTab() {
  const { can } = useSession();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const [editing, setEditing] = useState<{ open: boolean; company: Company | null }>({
    open: false,
    company: null,
  });
  const [deleting, setDeleting] = useState<Company | null>(null);

  const query = useInfiniteQuery({
    queryKey: queryKeys.companies({ q }),
    queryFn: ({ pageParam }) =>
      apiFetch<Page<Company>>(`/companies${qs({ q, limit: 25, cursor: pageParam })}`),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const companies = query.data?.pages.flatMap((p) => p.data) ?? [];

  const remove = useMutation({
    mutationFn: (company: Company) => apiFetch(`/companies/${company.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Empresa dada de baja');
      setDeleting(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.companiesAll });
      void queryClient.invalidateQueries({ queryKey: queryKeys.customersAll });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <SearchInput
          placeholder="Buscar por nombre o dominio"
          aria-label="Buscar empresas"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Button variant="secondary" onClick={() => setEditing({ open: true, company: null })}>
          <Plus aria-hidden />
          Nueva empresa
        </Button>
      </div>
      <section className="overflow-hidden rounded-lg bg-surface shadow-ring">
        {query.isPending && query.isPaused ? (
          <NotSaved />
        ) : query.isPending ? (
          <RowsSkeleton />
        ) : query.isError ? (
          <QueryError error={query.error} onRetry={() => void query.refetch()} />
        ) : companies.length === 0 ? (
          <NoResults
            icon={Building2}
            title={q ? `Ninguna empresa coincide con «${q}»` : 'Todavía no hay empresas'}
            description={
              q ? undefined : 'Agrupá a los clientes que trabajan en la misma organización.'
            }
          />
        ) : (
          <>
            <CardList>
              {companies.map((company) => (
                <ListCard
                  key={company.id}
                  onOpen={() => setEditing({ open: true, company })}
                  openLabel={`Editar ${company.name}`}
                  title={company.name}
                  meta={[
                    company.domain,
                    company.customerCount === 1 ? '1 cliente' : `${company.customerCount} clientes`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  actions={
                    can('companies:delete') ? (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Dar de baja ${company.name}`}
                        onClick={() => setDeleting(company)}
                      >
                        <Trash2 />
                      </Button>
                    ) : null
                  }
                />
              ))}
            </CardList>
            <Table hideOnMobile>
              <thead>
                <tr>
                  <Th>Empresa</Th>
                  <Th className="max-sm:hidden">Dominio</Th>
                  <Th>Clientes</Th>
                  <Th className="w-0">
                    <span className="sr-only">Acciones</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {companies.map((company) => (
                  <Tr key={company.id} className="hover:bg-hover">
                    <Td>
                      <span className="block font-medium">{company.name}</span>
                      {company.notes ? (
                        <span className="block max-w-[420px] truncate text-[12.5px] text-ink-3">
                          {company.notes}
                        </span>
                      ) : null}
                    </Td>
                    <Td className="text-ink-2 max-sm:hidden">
                      {company.domain ?? <span className="text-ink-3">—</span>}
                    </Td>
                    <Td className="text-ink-2 tabular-nums">{company.customerCount}</Td>
                    <Td>
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Editar ${company.name}`}
                          onClick={() => setEditing({ open: true, company })}
                        >
                          <Pencil />
                        </Button>
                        {can('companies:delete') ? (
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Dar de baja ${company.name}`}
                            onClick={() => setDeleting(company)}
                          >
                            <Trash2 />
                          </Button>
                        ) : null}
                      </div>
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            <TableFooter>
              <span>
                {companies.length} {companies.length === 1 ? 'empresa' : 'empresas'}
              </span>
              {query.hasNextPage ? (
                <Button
                  variant="secondary"
                  size="sm"
                  loading={query.isFetchingNextPage}
                  onClick={() => void query.fetchNextPage()}
                >
                  {query.isFetchingNextPage ? 'Cargando…' : 'Cargar más'}
                </Button>
              ) : null}
            </TableFooter>
          </>
        )}
      </section>

      <CompanyDialog {...editing} onOpenChange={(open) => setEditing((s) => ({ ...s, open }))} />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={`¿Dar de baja ${deleting?.name ?? ''}?`}
        description="Sus clientes quedan sin empresa; sus fichas y tickets no cambian."
        confirmLabel="Dar de baja"
        pendingLabel="Dando de baja…"
        pending={remove.isPending}
        onConfirm={() => {
          if (deleting) remove.mutate(deleting);
        }}
      />
    </>
  );
}

function CompanyDialog({
  open,
  company,
  onOpenChange,
}: {
  open: boolean;
  company: Company | null;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const form = useForm<FormIn, unknown, FormOut>({ resolver: zodResolver(createCompanySchema) });
  const { errors } = form.formState;

  useEffect(() => {
    if (open) {
      form.reset({
        name: company?.name ?? '',
        domain: company?.domain ?? '',
        notes: company?.notes ?? '',
      });
    }
  }, [open, company, form]);

  const save = useMutation({
    mutationFn: (values: FormOut) =>
      company
        ? apiFetch<Company>(`/companies/${company.id}`, { method: 'PATCH', json: values })
        : apiFetch<Company>('/companies', { method: 'POST', json: values }),
    onSuccess: (saved) => {
      toast.success(company ? 'Empresa actualizada' : `Creamos ${saved.name}`);
      void queryClient.invalidateQueries({ queryKey: queryKeys.companiesAll });
      void queryClient.invalidateQueries({ queryKey: queryKeys.customersAll });
      onOpenChange(false);
    },
    onError: (error) => applyApiError(error, form.setError, ['name', 'domain', 'notes']),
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
      title={company ? 'Editar empresa' : 'Nueva empresa'}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" form="company-form" loading={save.isPending}>
            {save.isPending ? 'Guardando…' : 'Guardar'}
          </Button>
        </>
      }
    >
      <form
        id="company-form"
        noValidate
        className="flex flex-col gap-4"
        onSubmit={form.handleSubmit((values) => {
          save.mutate(values);
        })}
      >
        <Field label="Nombre" error={errors.name?.message}>
          {(props) => <Input autoFocus {...props} {...form.register('name')} />}
        </Field>
        <Field label="Dominio" optional hint="Ejemplo: empresa.com" error={errors.domain?.message}>
          {(props) => <Input {...props} {...form.register('domain')} />}
        </Field>
        <Field label="Notas" optional error={errors.notes?.message}>
          {(props) => <Textarea rows={3} {...props} {...form.register('notes')} />}
        </Field>
        <FormError message={form.formState.errors.root?.server?.message} />
      </form>
    </Dialog>
  );
}
