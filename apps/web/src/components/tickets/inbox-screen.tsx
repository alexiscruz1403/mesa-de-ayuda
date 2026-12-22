'use client';

import {
  type Page,
  type TicketSort,
  type TicketSummary,
  type TicketView,
  type ViewCounts,
  ticketPriorities,
  ticketSorts,
  ticketStatuses,
  ticketViews,
} from '@helpdesk/shared';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { CircleCheck, Inbox, Plus, SearchX } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { PageHeader } from '@/components/page-header';
import { NoResults, QueryError } from '@/components/query-state';
import { RowsSkeleton } from '@/components/skeletons';
import { FilterSelect, SearchInput } from '@/components/search-input';
import { Button } from '@/components/ui/button';
import { useLiveTickets } from '@/hooks/use-live-tickets';
import { TableFooter } from '@/components/ui/table';
import { apiFetch } from '@/lib/api-client';
import { useSession } from '@/lib/auth/auth-provider';
import { priorityLabels, statusLabels } from '@/lib/labels';
import { qs } from '@/lib/query-string';
import { queryKeys } from '@/lib/query-keys';
import { TabPanel, Tabs } from '@/components/ui/tabs';
import { useDebounced } from '@/lib/use-debounced';
import { cn } from '@/lib/utils';
import { TicketTable } from './ticket-table';
import { useTags, useTeams } from './use-catalog';

const viewLabels: Record<TicketView, string> = {
  mine: 'Mis tickets',
  unassigned: 'Sin asignar',
  sla_risk: 'SLA en riesgo',
  breached: 'Vencidos',
  all: 'Todos',
};

const sortLabels: Record<TicketSort, string> = {
  '-updatedAt': 'Actualizados recientemente',
  '-createdAt': 'Más nuevos primero',
  createdAt: 'Más antiguos primero',
  dueAt: 'Vencimiento del SLA',
};

const emptyViews: Record<TicketView, { title: string; description: string }> = {
  mine: {
    title: 'No tenés tickets asignados',
    description: 'Tomá uno de «Sin asignar» o esperá a que te asignen uno.',
  },
  unassigned: {
    title: 'No hay tickets sin asignar',
    description: 'Todos los tickets activos de tus equipos tienen a alguien a cargo.',
  },
  sla_risk: {
    title: 'Ningún ticket está en riesgo',
    description: 'Cuando un SLA llegue al 80 % de su tiempo, el ticket aparece acá.',
  },
  breached: {
    title: 'No hay tickets vencidos',
    description: 'Todos los tickets están dentro de su SLA.',
  },
  all: { title: 'Todavía no hay tickets', description: 'Los tickets nuevos aparecen acá.' },
};

const filterKeys = ['status', 'priority', 'teamId', 'assigneeId', 'tag'] as const;

/** RF-14, RF-15: quick views, filters, sort and cursor pagination, all kept in the URL. */
export function InboxScreen() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { user } = useSession();
  const defaultView: TicketView = user?.role === 'agent' ? 'mine' : 'all';
  useLiveTickets();

  const viewParam = params.get('view') as TicketView | null;
  const view = viewParam && ticketViews.includes(viewParam) ? viewParam : defaultView;
  const sortParam = params.get('sort') as TicketSort | null;
  const sort = sortParam && ticketSorts.includes(sortParam) ? sortParam : '-updatedAt';
  const filters = Object.fromEntries(
    filterKeys.map((key) => [key, params.get(key) ?? '']),
  ) as Record<(typeof filterKeys)[number], string>;

  const [search, setSearch] = useState(params.get('q') ?? '');
  const q = useDebounced(search.trim());

  function update(changes: Record<string, string | null>) {
    const next = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    const text = next.toString();
    router.replace(text ? `${pathname}?${text}` : pathname, { scroll: false });
  }

  // The debounced search goes to the URL too, so a reload keeps it.
  useEffect(() => {
    if ((params.get('q') ?? '') !== q) update({ q: q || null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const query = { view, sort, q, ...filters };
  const tickets = useInfiniteQuery({
    queryKey: queryKeys.tickets(query),
    queryFn: ({ pageParam }) =>
      apiFetch<Page<TicketSummary>>(`/tickets${qs({ ...query, limit: 25, cursor: pageParam })}`),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const counts = useQuery({
    queryKey: queryKeys.viewCounts,
    queryFn: () => apiFetch<ViewCounts>('/tickets/views/counts'),
  });
  const teams = useTeams();
  const tags = useTags();

  const rows = tickets.data?.pages.flatMap((p) => p.data) ?? [];
  const activeFilters = filterKeys.filter((key) => filters[key]);
  const filtered = activeFilters.length > 0 || q !== '';
  const members = [
    ...new Map(
      (teams.data ?? []).flatMap((t) => t.members).map((m) => [m.userId, m.fullName]),
    ).entries(),
  ].sort((a, b) => a[1].localeCompare(b[1]));

  return (
    <>
      <PageHeader
        title="Bandeja"
        refresh={[queryKeys.ticketsAll, queryKeys.teams, queryKeys.tags]}
        actions={
          <Button asChild className="nav:hidden">
            <Link href="/app/tickets/new">
              <Plus aria-hidden />
              Nuevo ticket
            </Link>
          </Button>
        }
      />

      <Tabs
        id="inbox"
        label="Vistas"
        value={view}
        onChange={(id) => update({ view: id === defaultView ? null : id })}
        className="mb-3"
        items={ticketViews.map((id) => ({
          value: id,
          label: (
            <>
              {viewLabels[id]}
              {counts.data ? (
                <span
                  className={cn(
                    'min-w-5 rounded-full px-1.5 text-center font-mono text-[11px] leading-[18px]',
                    id === 'breached' && counts.data[id] > 0
                      ? 'bg-bad-soft text-bad-ink'
                      : 'bg-surface-3 text-ink-2',
                  )}
                >
                  {counts.data[id]}
                </span>
              ) : null}
            </>
          ),
        }))}
      />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SearchInput
          placeholder="Buscar por asunto, cliente o #número"
          aria-label="Buscar tickets"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="max-w-[260px]"
        />
        <FilterSelect
          aria-label="Estado"
          active={!!filters.status}
          value={filters.status}
          onChange={(e) => update({ status: e.target.value })}
        >
          <option value="">Estado</option>
          {ticketStatuses.map((s) => (
            <option key={s} value={s}>
              {statusLabels[s]}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect
          aria-label="Prioridad"
          active={!!filters.priority}
          value={filters.priority}
          onChange={(e) => update({ priority: e.target.value })}
        >
          <option value="">Prioridad</option>
          {ticketPriorities.map((p) => (
            <option key={p} value={p}>
              {priorityLabels[p]}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect
          aria-label="Asignado"
          className="w-[132px] truncate"
          active={!!filters.assigneeId}
          value={filters.assigneeId}
          onChange={(e) => update({ assigneeId: e.target.value })}
        >
          <option value="">Asignado</option>
          <option value="me">A mí</option>
          <option value="none">Sin asignar</option>
          {members.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect
          aria-label="Equipo"
          className="w-[132px] truncate"
          active={!!filters.teamId}
          value={filters.teamId}
          onChange={(e) => update({ teamId: e.target.value })}
        >
          <option value="">Equipo</option>
          {teams.data?.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name} · {t.departmentName}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect
          aria-label="Etiqueta"
          className="w-[132px] truncate"
          active={!!filters.tag}
          value={filters.tag}
          onChange={(e) => update({ tag: e.target.value })}
        >
          <option value="">Etiqueta</option>
          {tags.data?.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </FilterSelect>
        {filtered ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setSearch('');
              update({ ...Object.fromEntries(filterKeys.map((k) => [k, null])), q: null });
            }}
          >
            Limpiar filtros
          </Button>
        ) : null}
        <FilterSelect
          aria-label="Orden"
          className="ml-auto"
          value={sort}
          onChange={(e) =>
            update({ sort: e.target.value === '-updatedAt' ? null : e.target.value })
          }
        >
          {ticketSorts.map((s) => (
            <option key={s} value={s}>
              Orden: {sortLabels[s]}
            </option>
          ))}
        </FilterSelect>
      </div>

      <TabPanel
        id="inbox"
        value={view}
        className="overflow-hidden rounded-lg bg-surface shadow-ring"
      >
        {tickets.isPending ? (
          <RowsSkeleton rows={8} columns={6} rowHeight={51} />
        ) : tickets.isError ? (
          <QueryError error={tickets.error} onRetry={() => void tickets.refetch()} />
        ) : rows.length === 0 ? (
          filtered ? (
            <NoResults
              icon={SearchX}
              title={
                q ? `Ningún ticket coincide con «${q}»` : 'Ningún ticket coincide con los filtros'
              }
              description="Probá quitar algún filtro o buscar en la vista «Todos»."
              action={
                <Button
                  variant="secondary"
                  onClick={() => {
                    setSearch('');
                    update({ ...Object.fromEntries(filterKeys.map((k) => [k, null])), q: null });
                  }}
                >
                  Limpiar filtros
                </Button>
              }
            />
          ) : (
            <NoResults
              icon={view === 'mine' || view === 'all' ? Inbox : CircleCheck}
              title={emptyViews[view].title}
              description={emptyViews[view].description}
            />
          )
        ) : (
          <>
            <TicketTable tickets={rows} hrefOf={(t) => `/app/tickets/${t.number}`} />
            <TableFooter>
              <span>
                {rows.length} {rows.length === 1 ? 'ticket' : 'tickets'} · ordenados por{' '}
                {sortLabels[sort].toLowerCase()}
              </span>
              {tickets.hasNextPage ? (
                <Button
                  variant="secondary"
                  size="sm"
                  loading={tickets.isFetchingNextPage}
                  onClick={() => void tickets.fetchNextPage()}
                >
                  {tickets.isFetchingNextPage ? 'Cargando…' : 'Cargar más'}
                </Button>
              ) : null}
            </TableFooter>
          </>
        )}
      </TabPanel>
    </>
  );
}
