'use client';

import {
  type Page,
  type TicketDetail,
  type TicketPriority,
  type TicketStatus,
  type TicketSummary,
  ticketPriorities,
  ticketStatuses,
} from '@helpdesk/shared';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  GitMerge,
  Hand,
  Mail,
  Plus,
  ShieldAlert,
  Users,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useState } from 'react';
import { NotSaved, QueryError } from '@/components/query-state';
import { TicketSkeleton } from '@/components/skeletons';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/field';
import { RefreshButton } from '@/components/ui/refresh-button';
import { TicketConversation } from '@/components/chat/ticket-conversation';
import { ApiRequestError, apiFetch } from '@/lib/api-client';
import { useSession } from '@/lib/auth/auth-provider';
import { channelLabels, formatDateTime, priorityLabels, statusOptionLabels } from '@/lib/labels';
import { qs } from '@/lib/query-string';
import { useOffline } from '@/lib/offline/connection';
import { queryKeys } from '@/lib/query-keys';
import { cn } from '@/lib/utils';
import { Avatar, PriorityIndicator, SlaBadge, StatusBadge, TagPill } from './indicators';
import { CsatStars } from './csat';
import { MergeDialog } from './merge-dialog';
import { MergedBanner } from './merged-banner';
import { ReassignDialog } from './reassign-dialog';
import { SlaPanel } from './sla-panel';
import { useCategories, useTags, useTeams } from './use-catalog';
import { ticketApi, useTicket, useTicketMutation } from './use-ticket';
import { TicketNotFound } from './ticket-not-found';

/** Console ticket detail (DESIGN §5.1): conversation on the left, 330 px properties on the right. */
export function TicketDetailScreen({ number }: { number: number }) {
  const ticket = useTicket(number);
  if (ticket.isPending && ticket.isPaused) return <NotSaved />;
  if (ticket.isPending) {
    return <TicketSkeleton panel />;
  }
  if (ticket.isError) {
    if (ticket.error instanceof ApiRequestError && ticket.error.status === 404) {
      return <TicketNotFound backHref="/app/inbox" backLabel="Volver a la bandeja" />;
    }
    return (
      <div className="rounded-lg bg-surface shadow-ring">
        <QueryError error={ticket.error} onRetry={() => void ticket.refetch()} />
      </div>
    );
  }
  return <Loaded ticket={ticket.data} />;
}

function Loaded({ ticket }: { ticket: TicketDetail }) {
  const { user, can } = useSession();
  const offline = useOffline();
  const teams = useTeams();
  const [reassigning, setReassigning] = useState(false);
  const [merging, setMerging] = useState(false);
  const closed = ticket.status === 'closed';
  const isAgent = user?.role === 'agent';
  const myTeamIds = new Set(
    (teams.data ?? []).filter((t) => t.members.some((m) => m.userId === user?.id)).map((t) => t.id),
  );
  const canTake =
    isAgent && !closed && !ticket.assignee && !!ticket.team && myTeamIds.has(ticket.team.id);

  const status = useTicketMutation(
    ticket.number,
    (next: TicketStatus) => ticketApi.status(ticket.number, { status: next }),
    (updated) =>
      updated.status === 'resolved' ? `Marcaste #${updated.number} como resuelto` : null,
  );
  const take = useTicketMutation(
    ticket.number,
    () => ticketApi.assign(ticket.number, { assigneeId: user?.id }),
    (updated) => `Tomaste el ticket #${updated.number}`,
  );

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 nav:grid-cols-[minmax(0,1fr)_var(--side-w)]">
      <div className="flex min-w-0 flex-col gap-4">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="mb-1 flex items-center gap-1">
              <Link
                href="/app/inbox"
                className="inline-flex items-center gap-1.5 text-[13px] text-ink-2 hover:text-ink"
              >
                <ArrowLeft aria-hidden className="size-3.5" strokeWidth={1.75} />
                Bandeja
              </Link>
              <RefreshButton keys={[queryKeys.ticket(ticket.number), queryKeys.ticketsAll]} />
            </div>
            <h1 className="text-[17px] font-semibold tracking-[-0.025em] text-balance">
              <span className="font-mono font-normal text-ink-3">#{ticket.number}</span>{' '}
              {ticket.subject}
            </h1>
            <p className="mt-2 flex flex-wrap items-center gap-2.5">
              <StatusBadge status={ticket.status} />
              <PriorityIndicator priority={ticket.priority} />
              <SlaBadge
                state={ticket.slaResolutionState}
                dueAt={ticket.resolutionDueAt}
                pausedAt={ticket.slaPausedAt}
              />
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canTake ? (
              <Button
                variant="secondary"
                disabled={offline}
                loading={take.isPending}
                onClick={() => take.mutate(undefined)}
              >
                <Hand aria-hidden />
                {take.isPending ? 'Tomando…' : 'Tomar ticket'}
              </Button>
            ) : null}
            {can('tickets:assign') && !isAgent && !closed ? (
              <Button variant="secondary" disabled={offline} onClick={() => setReassigning(true)}>
                <Users aria-hidden />
                Reasignar
              </Button>
            ) : null}
            {can('tickets:merge') && !closed ? (
              <Button variant="secondary" disabled={offline} onClick={() => setMerging(true)}>
                <GitMerge aria-hidden />
                Fusionar…
              </Button>
            ) : null}
            {ticket.status !== 'resolved' && !closed ? (
              <Button
                disabled={offline}
                loading={status.isPending}
                onClick={() => status.mutate('resolved')}
              >
                <Check aria-hidden />
                {status.isPending ? 'Resolviendo…' : 'Resolver'}
              </Button>
            ) : null}
          </div>
        </header>

        {ticket.mergedInto ? (
          <MergedBanner
            target={ticket.mergedInto}
            href={`/app/tickets/${ticket.mergedInto.number}`}
          />
        ) : null}

        <section className="rounded-lg bg-surface p-5 shadow-ring">
          <div className="mb-3 flex items-center gap-2.5">
            <Avatar name={ticket.customer.fullName} size="sm" />
            <div className="min-w-0 flex-1 text-[13px]">
              <b className="font-semibold">{ticket.customer.fullName}</b>
              <span className="text-ink-3"> · {channelLabels[ticket.channel]}</span>
              {ticket.createdBy ? (
                <span className="text-ink-3"> · registrado por {ticket.createdBy.fullName}</span>
              ) : null}
            </div>
            <time dateTime={ticket.createdAt} className="font-mono text-[11.5px] text-ink-3">
              {formatDateTime(ticket.createdAt)}
            </time>
          </div>
          <p className="text-[14px] leading-relaxed whitespace-pre-wrap">{ticket.description}</p>
        </section>

        <TicketConversation ticket={ticket} perspective="staff" />
      </div>

      <PropertiesPanel ticket={ticket} closed={closed} onReassign={() => setReassigning(true)} />

      <MergeDialog ticket={ticket} open={merging} onOpenChange={setMerging} />

      {teams.data ? (
        <ReassignDialog
          key={reassigning ? 'open' : 'closed'}
          ticket={ticket}
          teams={teams.data}
          open={reassigning}
          onOpenChange={setReassigning}
        />
      ) : null}
    </div>
  );
}

function Prop({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[92px_minmax(0,1fr)] items-center gap-2 py-1.5">
      <span className="text-[12.5px] text-ink-3">{label}</span>
      <div className="min-w-0 text-[13.5px]">{children}</div>
    </div>
  );
}

const inlineSelect = 'h-[32px] text-[13.5px]';

function PropertiesPanel({
  ticket,
  closed,
  onReassign,
}: {
  ticket: TicketDetail;
  closed: boolean;
  onReassign: () => void;
}) {
  const { user, can } = useSession();
  const isAgent = user?.role === 'agent';
  const categories = useCategories();
  const tags = useTags();
  const offline = useOffline();
  const editable = can('tickets:update') && !closed && !offline;
  const assignable = can('tickets:assign') && !isAgent && !closed && !offline;
  const n = ticket.number;

  const status = useTicketMutation(
    n,
    (next: TicketStatus) => ticketApi.status(n, { status: next }),
    (updated) =>
      `Ticket #${updated.number} pasó a ${statusOptionLabels[updated.status].toLowerCase()}`,
  );
  const update = useTicketMutation(n, (json: object) => ticketApi.update(n, json));
  const addTag = useTicketMutation(n, (tagId: string) => ticketApi.addTag(n, tagId));
  const removeTag = useTicketMutation(n, (tagId: string) => ticketApi.removeTag(n, tagId));

  // `new` cannot be chosen by hand; it only shows while the ticket is new.
  const statusOptions = ticketStatuses.filter((s) => s !== 'new' || ticket.status === 'new');
  const availableTags = (tags.data ?? []).filter((t) => !ticket.tags.some((x) => x.id === t.id));

  return (
    <aside aria-label="Propiedades del ticket" className="flex min-w-0 flex-col gap-4">
      <section className="rounded-lg bg-surface px-4 py-3 shadow-ring">
        <h2 className="mb-1 text-[14px] font-semibold">Propiedades</h2>
        <Prop label="Estado">
          <Select
            aria-label="Estado"
            className={inlineSelect}
            value={ticket.status}
            disabled={!editable || status.isPending}
            onChange={(e) => status.mutate(e.target.value as TicketStatus)}
          >
            {statusOptions.map((s) => (
              <option key={s} value={s} disabled={s === 'new'}>
                {statusOptionLabels[s]}
              </option>
            ))}
          </Select>
        </Prop>
        <Prop label="Prioridad">
          <Select
            aria-label="Prioridad"
            className={inlineSelect}
            value={ticket.priority}
            disabled={!editable || update.isPending}
            onChange={(e) => update.mutate({ priority: e.target.value as TicketPriority })}
          >
            {ticketPriorities.map((p) => (
              <option key={p} value={p}>
                {priorityLabels[p]}
              </option>
            ))}
          </Select>
        </Prop>
        <Prop label="Categoría">
          <Select
            aria-label="Categoría"
            className={inlineSelect}
            value={ticket.category?.id ?? ''}
            disabled={!editable || update.isPending}
            onChange={(e) => update.mutate({ categoryId: e.target.value || null })}
          >
            <option value="">Sin categoría</option>
            {categories.data
              ?.filter((c) => c.isActive || c.id === ticket.category?.id)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </Select>
        </Prop>
        <Prop label="Equipo">
          <PropButton disabled={!assignable} onClick={onReassign}>
            {ticket.team ? (
              ticket.team.name
            ) : (
              <span className="text-ink-3">Sin equipo (triage)</span>
            )}
          </PropButton>
        </Prop>
        <Prop label="Asignado">
          <PropButton disabled={!assignable} onClick={onReassign}>
            <Avatar name={ticket.assignee?.fullName ?? null} size="xs" />
            <span className={cn('truncate', !ticket.assignee && 'text-ink-3')}>
              {ticket.assignee?.fullName ?? 'Sin asignar'}
            </span>
          </PropButton>
        </Prop>
        <Prop label="Departamento">
          <span className={cn(!ticket.department && 'text-ink-3')}>
            {ticket.department?.name ?? 'Sin departamento'}
          </span>
        </Prop>
        <Prop label="Etiquetas">
          <span className="flex flex-wrap items-center gap-1.5">
            {ticket.tags.map((tag) => (
              <TagPill key={tag.id} tag={tag} className={editable ? 'pr-1' : undefined}>
                {editable ? (
                  <button
                    type="button"
                    aria-label={`Quitar la etiqueta ${tag.name}`}
                    onClick={() => removeTag.mutate(tag.id)}
                    className="grid size-4 place-items-center rounded-full text-ink-3 hover:bg-hover hover:text-ink"
                  >
                    <X aria-hidden className="size-3" strokeWidth={1.75} />
                  </button>
                ) : null}
              </TagPill>
            ))}
            {editable && availableTags.length > 0 ? (
              <label className="relative inline-grid h-[22px] w-[26px] cursor-pointer place-items-center rounded-full text-ink-3 outline-dashed outline-1 -outline-offset-1 outline-line-2 hover:text-ink">
                <Plus aria-hidden className="size-3.5" strokeWidth={1.75} />
                <span className="sr-only">Agregar etiqueta</span>
                <select
                  className="absolute inset-0 cursor-pointer opacity-0"
                  value=""
                  onChange={(e) => e.target.value && addTag.mutate(e.target.value)}
                >
                  <option value="">Agregar etiqueta</option>
                  {availableTags.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {!editable && ticket.tags.length === 0 ? <span className="text-ink-3">—</span> : null}
          </span>
        </Prop>
        <Prop label="Canal">{channelLabels[ticket.channel]}</Prop>
        {ticket.csat ? (
          <Prop label="Satisfacción">
            <span className="flex flex-col gap-0.5 py-0.5">
              <CsatStars rating={ticket.csat.rating} />
              {ticket.csat.comment ? (
                <span className="text-[12.5px] break-words text-ink-2">
                  “{ticket.csat.comment}”
                </span>
              ) : null}
            </span>
          </Prop>
        ) : null}
      </section>

      <SlaPanel ticket={ticket} />

      <CustomerCard ticket={ticket} />
    </aside>
  );
}

function PropButton({
  children,
  disabled,
  onClick,
}: {
  children: ReactNode;
  disabled: boolean;
  onClick: () => void;
}) {
  if (disabled) return <span className="flex min-w-0 items-center gap-2">{children}</span>;
  return (
    <button
      type="button"
      onClick={onClick}
      className="-mx-2 flex h-8 w-[calc(100%+16px)] min-w-0 items-center gap-2 rounded-md px-2 text-left transition-colors duration-100 hover:bg-hover"
    >
      {children}
      <ChevronRight
        aria-hidden
        className="ml-auto size-3.5 shrink-0 text-ink-3"
        strokeWidth={1.75}
      />
    </button>
  );
}

function CustomerCard({ ticket }: { ticket: TicketDetail }) {
  const { customer } = ticket;
  const others = useQuery({
    queryKey: queryKeys.tickets({ customerId: customer.id, card: true }),
    queryFn: () =>
      apiFetch<Page<TicketSummary>>(`/customers/${customer.id}/tickets${qs({ limit: 6 })}`),
  });
  const list = (others.data?.data ?? []).filter((t) => t.id !== ticket.id).slice(0, 5);
  return (
    <section className="rounded-lg bg-surface px-4 py-3 shadow-ring">
      <h2 className="mb-2 text-[14px] font-semibold">Cliente</h2>
      <Link
        href={`/app/customers/${customer.id}`}
        className="-mx-2 flex items-center gap-2.5 rounded-md px-2 py-1.5 transition-colors duration-100 hover:bg-hover"
      >
        <Avatar name={customer.fullName} size="md" />
        <span className="min-w-0 flex-1">
          <b className="block truncate text-[13.5px] font-semibold">{customer.fullName}</b>
          <small className="block truncate text-[12.5px] text-ink-3">
            {customer.company?.name ?? 'Sin empresa'}
          </small>
        </span>
        <ChevronRight aria-hidden className="size-3.5 text-ink-3" strokeWidth={1.75} />
      </Link>
      <p className="mt-2 flex items-center gap-2 text-[12.5px] text-ink-2">
        <Mail aria-hidden className="size-3.5 text-ink-3" strokeWidth={1.75} />
        <span className="truncate">{customer.email}</span>
      </p>
      {ticket.channel === 'chat' ? (
        <p className="mt-2 flex items-start gap-2 rounded-md bg-warn-soft px-2.5 py-2 text-[12.5px] text-warn-ink">
          <ShieldAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.75} />
          <span>
            <b className="font-semibold">Email sin verificar.</b> Lo escribió un visitante en el
            chat: no compartas datos de la cuenta.
          </span>
        </p>
      ) : null}
      {list.length > 0 ? (
        <>
          <h3 className="mt-4 mb-1 text-[13px] font-semibold">Otros tickets</h3>
          <ul className="flex flex-col">
            {list.map((t) => (
              <li key={t.id}>
                <Link
                  href={`/app/tickets/${t.number}`}
                  className="-mx-2 flex h-9 items-center gap-2 rounded-md px-2 text-[13px] transition-colors duration-100 hover:bg-hover"
                >
                  <span className="font-mono text-[11.5px] text-ink-3">#{t.number}</span>
                  <span className="min-w-0 flex-1 truncate">{t.subject}</span>
                  <StatusBadge status={t.status} />
                </Link>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
