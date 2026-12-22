'use client';

import type { Customer, Page, TicketSummary } from '@helpdesk/shared';
import {
  type InfiniteData,
  type QueryClient,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { Search, X } from 'lucide-react';
import { useId, useState } from 'react';
import { OptionsSkeleton } from '@/components/skeletons';
import { Button } from '@/components/ui/button';
import { controlClass } from '@/components/ui/field';
import { apiFetch } from '@/lib/api-client';
import { useOffline } from '@/lib/offline/connection';
import { qs } from '@/lib/query-string';
import { queryKeys } from '@/lib/query-keys';
import { useDebounced } from '@/lib/use-debounced';
import { cn } from '@/lib/utils';
import { Avatar } from './indicators';

export type PickedCustomer = Pick<Customer, 'id' | 'fullName' | 'email' | 'company'>;

const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/** Customers of the saved lists of customers and tickets. */
function savedCustomers(queryClient: QueryClient, q: string): PickedCustomer[] {
  const rows = <T,>(queryKey: readonly string[]): T[] =>
    queryClient
      .getQueriesData<Page<T> | InfiniteData<Page<T>>>({ queryKey })
      .flatMap(([, data]) => {
        if (!data) return [];
        if ('pages' in data) return data.pages.flatMap((page) => page.data);
        // The counters of the views share the key and are not a list.
        return Array.isArray(data.data) ? data.data : [];
      });
  const all: PickedCustomer[] = [
    ...rows<Customer>(queryKeys.customersAll),
    ...rows<TicketSummary>(queryKeys.ticketsAll).map((ticket) => ticket.customer),
  ];
  const text = normalize(q);
  return [...new Map(all.map((customer) => [customer.id, customer])).values()]
    .filter((c) => normalize(`${c.fullName} ${c.email}`).includes(text))
    .slice(0, 6);
}

/** Search box with results to choose the customer of a ticket (combobox, keyboard friendly). */
export function CustomerPicker({
  value,
  onChange,
  invalid,
  describedBy,
  id,
}: {
  value: PickedCustomer | null;
  onChange: (customer: PickedCustomer | null) => void;
  invalid?: boolean;
  describedBy?: string;
  id?: string;
}) {
  const listId = useId();
  const queryClient = useQueryClient();
  const offline = useOffline();
  const [search, setSearch] = useState('');
  const [active, setActive] = useState(0);
  const q = useDebounced(search.trim());
  const results = useQuery({
    queryKey: queryKeys.customers({ q, picker: true }),
    queryFn: () => apiFetch<Page<Customer>>(`/customers${qs({ q, limit: 6 })}`),
    enabled: q.length >= 2,
  });
  // Without a connection, among the ones already on the device.
  const options = offline ? savedCustomers(queryClient, q) : (results.data?.data ?? []);

  if (value) {
    return (
      <div className="flex h-[46px] items-center gap-2.5 rounded-md bg-surface px-2.5 shadow-control">
        <Avatar name={value.fullName} size="sm" />
        <span className="min-w-0 flex-1">
          <b className="block truncate text-[13.5px] font-semibold">{value.fullName}</b>
          <small className="block truncate text-[12px] text-ink-3">
            {value.email}
            {value.company ? ` · ${value.company.name}` : ''}
          </small>
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Cambiar de cliente"
          onClick={() => onChange(null)}
        >
          <X />
        </Button>
      </div>
    );
  }

  const open = q.length >= 2;
  return (
    <div className="relative">
      <Search
        aria-hidden
        className="pointer-events-none absolute top-[11px] left-3 size-4 text-ink-3"
        strokeWidth={1.75}
      />
      <input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        placeholder="Buscá por nombre o email (al menos 2 letras)"
        className={cn(controlClass, 'h-[38px] pl-9')}
        value={search}
        onChange={(e) => {
          setSearch(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((i) => Math.min(i + 1, options.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
          } else if (e.key === 'Enter' && options[active]) {
            e.preventDefault();
            onChange(options[active]);
          }
        }}
      />
      {open ? (
        <ul
          id={listId}
          role="listbox"
          className="absolute inset-x-0 top-[42px] z-20 rounded-lg bg-surface-pop p-1.5 shadow-pop"
        >
          {results.isPending && !offline ? (
            <li>
              <OptionsSkeleton />
            </li>
          ) : options.length === 0 ? (
            <li className="px-2.5 py-2 text-[13px] text-ink-3">
              {offline
                ? `Ningún cliente guardado en este dispositivo coincide con «${q}».`
                : `Ningún cliente coincide con «${q}». Creá la ficha desde Clientes.`}
            </li>
          ) : (
            options.map((customer, index) => (
              <li
                key={customer.id}
                role="option"
                aria-selected={index === active}
                onMouseDown={(e) => {
                  e.preventDefault();
                  onChange(customer);
                }}
                onMouseEnter={() => setActive(index)}
                className={cn(
                  'flex h-[38px] cursor-pointer items-center gap-2.5 rounded-sm px-2 text-[13px]',
                  index === active && 'bg-hover',
                )}
              >
                <Avatar name={customer.fullName} size="xs" />
                <span className="min-w-0 flex-1 truncate">
                  <b className="font-semibold">{customer.fullName}</b>
                  <span className="text-ink-3"> · {customer.email}</span>
                </span>
                {customer.company ? (
                  <span className="truncate text-[12px] text-ink-3">{customer.company.name}</span>
                ) : null}
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}
