'use client';

import type { Customer, Page } from '@helpdesk/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { UserPlus, Users } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { PageHeader } from '@/components/page-header';
import { NoResults, QueryError, RowsSkeleton } from '@/components/query-state';
import { SearchInput } from '@/components/search-input';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CardList, ListCard } from '@/components/ui/card-list';
import { Table, TableFooter, Td, Th, Tr } from '@/components/ui/table';
import { apiFetch } from '@/lib/api-client';
import { qs } from '@/lib/query-string';
import { queryKeys } from '@/lib/query-keys';
import { useDebounced } from '@/lib/use-debounced';
import { cn } from '@/lib/utils';
import { CompaniesTab } from './companies-tab';
import { CustomerDialog } from './customer-dialog';

type Tab = 'customers' | 'companies';

const tabs = [
  ['customers', 'Clientes'],
  ['companies', 'Empresas'],
] as const;

/** RF-05 to RF-07: customers and companies, in two tabs. */
export function CustomersScreen() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tab: Tab = params.get('tab') === 'companies' ? 'companies' : 'customers';
  const [creating, setCreating] = useState(false);

  return (
    <>
      <PageHeader
        title="Clientes"
        actions={
          tab === 'customers' ? (
            <Button onClick={() => setCreating(true)}>
              <UserPlus aria-hidden />
              Nuevo cliente
            </Button>
          ) : null
        }
      />
      <div
        role="tablist"
        aria-label="Clientes y empresas"
        className="mb-4 flex gap-5 shadow-[0_-1px_0_var(--line)_inset]"
      >
        {tabs.map(([value, label]) => (
          <button
            key={value}
            role="tab"
            type="button"
            aria-selected={tab === value}
            onClick={() =>
              router.replace(value === 'customers' ? pathname : `${pathname}?tab=companies`)
            }
            className={cn(
              'relative h-9 text-[13.5px] font-medium transition-colors duration-100',
              tab === value
                ? 'text-ink after:absolute after:inset-x-0 after:bottom-0 after:h-[1.5px] after:bg-ink'
                : 'text-ink-2 hover:text-ink',
            )}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'customers' ? <CustomersTab /> : <CompaniesTab />}
      <CustomerDialog open={creating} onOpenChange={setCreating} />
    </>
  );
}

function CustomersTab() {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const query = useInfiniteQuery({
    queryKey: queryKeys.customers({ q }),
    queryFn: ({ pageParam }) =>
      apiFetch<Page<Customer>>(`/customers${qs({ q, limit: 25, cursor: pageParam })}`),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const customers = query.data?.pages.flatMap((p) => p.data) ?? [];

  return (
    <>
      <div className="mb-3">
        <SearchInput
          placeholder="Buscar por nombre o email"
          aria-label="Buscar clientes"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      <section className="overflow-hidden rounded-lg bg-surface shadow-ring">
        {query.isPending ? (
          <RowsSkeleton />
        ) : query.isError ? (
          <QueryError error={query.error} onRetry={() => void query.refetch()} />
        ) : customers.length === 0 ? (
          <NoResults
            icon={Users}
            title={q ? `Ningún cliente coincide con «${q}»` : 'Todavía no hay clientes'}
            description={
              q
                ? 'Probá con otra parte del nombre o del email.'
                : 'Se crean al registrarse en el portal o desde acá.'
            }
          />
        ) : (
          <>
            <CardList>
              {customers.map((customer) => (
                <ListCard
                  key={customer.id}
                  href={`/app/customers/${customer.id}`}
                  title={customer.fullName}
                  meta={
                    <>
                      <span className="block truncate">{customer.email}</span>
                      {customer.company ? (
                        <span className="block truncate">{customer.company.name}</span>
                      ) : null}
                    </>
                  }
                  badges={
                    <Badge tone={customer.hasAccount ? 'ok' : 'neutral'}>
                      {customer.hasAccount ? 'Con cuenta' : 'Sin cuenta'}
                    </Badge>
                  }
                />
              ))}
            </CardList>
            <Table hideOnMobile>
              <thead>
                <tr>
                  <Th>Cliente</Th>
                  <Th className="max-md:hidden">Empresa</Th>
                  <Th className="max-lg:hidden">Teléfono</Th>
                  <Th>Portal</Th>
                </tr>
              </thead>
              <tbody>
                {customers.map((customer) => (
                  <Tr
                    key={customer.id}
                    className="cursor-pointer hover:bg-hover"
                    onClick={() => router.push(`/app/customers/${customer.id}`)}
                  >
                    <Td>
                      <Link
                        href={`/app/customers/${customer.id}`}
                        className="block truncate font-medium outline-none focus-visible:underline"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {customer.fullName}
                      </Link>
                      <span className="block truncate text-[12.5px] text-ink-3">
                        {customer.email}
                      </span>
                    </Td>
                    <Td className="text-ink-2 max-md:hidden">
                      {customer.company?.name ?? <span className="text-ink-3">—</span>}
                    </Td>
                    <Td className="text-ink-2 max-lg:hidden">
                      {customer.phone ?? <span className="text-ink-3">—</span>}
                    </Td>
                    <Td>
                      <Badge tone={customer.hasAccount ? 'ok' : 'neutral'}>
                        {customer.hasAccount ? 'Con cuenta' : 'Sin cuenta'}
                      </Badge>
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            <TableFooter>
              <span>
                {customers.length} {customers.length === 1 ? 'cliente' : 'clientes'} · ordenados por
                nombre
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
    </>
  );
}
