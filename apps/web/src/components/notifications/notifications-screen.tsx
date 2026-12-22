'use client';

import type { Notification, Page } from '@helpdesk/shared';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  BellOff,
  CheckCheck,
  CircleDot,
  Lock,
  type LucideIcon,
  Timer,
  TriangleAlert,
  MessageSquare,
  TicketPlus,
  UserCheck,
  ArrowUpRight,
  Star,
} from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { Segmented } from '@/components/auth/segmented';
import { EmptyState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { NotSaved, QueryError } from '@/components/query-state';
import { ListSkeleton } from '@/components/skeletons';
import { Button } from '@/components/ui/button';
import { TableFooter } from '@/components/ui/table';
import { apiFetch } from '@/lib/api-client';
import { formatDateTime, formatRelative } from '@/lib/labels';
import { qs } from '@/lib/query-string';
import { queryKeys } from '@/lib/query-keys';
import { useNow } from '@/lib/use-now';
import { cn } from '@/lib/utils';
import { describeNotification, useUnreadCount } from './use-notifications';

type Filter = 'all' | 'unread';

function iconOf(n: Notification): LucideIcon {
  switch (n.type) {
    case 'new_message':
      return n.data.isInternal === true ? Lock : MessageSquare;
    case 'new_ticket':
      return TicketPlus;
    case 'ticket_status':
      return CircleDot;
    case 'sla_warning':
      return Timer;
    case 'sla_breached':
      return TriangleAlert;
    case 'ticket_escalated':
      return ArrowUpRight;
    case 'csat_received':
      return Star;
    default:
      return UserCheck;
  }
}

/** RF-49: the staff member's notifications, newest first. */
export function NotificationsScreen() {
  const [filter, setFilter] = useState<Filter>('all');
  const queryClient = useQueryClient();
  const unread = useUnreadCount();
  const now = useNow();
  const query = useInfiniteQuery({
    queryKey: queryKeys.notifications({ filter }),
    queryFn: ({ pageParam }) =>
      apiFetch<Page<Notification>>(
        `/notifications${qs({ unread: filter === 'unread' ? 'true' : undefined, limit: 30, cursor: pageParam })}`,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const items = query.data?.pages.flatMap((p) => p.data) ?? [];

  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.notificationsAll });
  const markRead = useMutation({
    mutationFn: (id: string) => apiFetch(`/notifications/${id}/read`, { method: 'POST' }),
    onSuccess: refresh,
  });
  const markAll = useMutation({
    mutationFn: () => apiFetch('/notifications/read-all', { method: 'POST' }),
    onSuccess: () => {
      toast.success('Marcaste todas como leídas');
      void refresh();
    },
    onError: () => toast.error('No pudimos marcarlas como leídas. Probá de nuevo.'),
  });

  return (
    <div className="mx-auto max-w-[760px]">
      <PageHeader
        title="Notificaciones"
        refresh={[queryKeys.notificationsAll]}
        actions={
          <Button
            variant="secondary"
            disabled={!unread.data?.count}
            loading={markAll.isPending}
            onClick={() => markAll.mutate()}
          >
            <CheckCheck aria-hidden />
            Marcar todas como leídas
          </Button>
        }
      />
      <div className="mb-3 max-w-[280px]">
        <Segmented
          label="Mostrar"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'Todas' },
            { value: 'unread', label: 'Sin leer' },
          ]}
        />
      </div>
      <section className="rounded-lg bg-surface shadow-ring">
        {query.isPending && query.isPaused ? (
          <NotSaved />
        ) : query.isPending ? (
          <ListSkeleton icon />
        ) : query.isError ? (
          <QueryError error={query.error} onRetry={() => void query.refetch()} />
        ) : items.length === 0 ? (
          <EmptyState
            icon={BellOff}
            title={filter === 'unread' ? 'Estás al día' : 'Todavía no tenés notificaciones'}
            description="Te avisamos acá cuando te asignen un ticket o un cliente responda en uno tuyo."
          />
        ) : (
          <>
            <ul>
              {items.map((n) => {
                const { title, detail } = describeNotification(n);
                const Icon = iconOf(n);
                const isUnread = !n.readAt;
                return (
                  <li key={n.id} className="shadow-[0_1px_0_var(--line)] last:shadow-none">
                    <Link
                      href={n.ticket ? `/app/tickets/${n.ticket.number}` : '/app/inbox'}
                      onClick={() => isUnread && markRead.mutate(n.id)}
                      className="flex gap-3 px-4 py-3 transition-colors duration-100 hover:bg-hover"
                    >
                      <Icon
                        aria-hidden
                        className={cn(
                          'mt-0.5 size-4 shrink-0',
                          isUnread ? 'text-accent' : 'text-ink-3',
                        )}
                        strokeWidth={1.75}
                      />
                      <span className="min-w-0 flex-1">
                        <span
                          className={cn(
                            'block text-[13.5px]',
                            isUnread ? 'font-semibold text-ink' : 'text-ink-2',
                          )}
                        >
                          {title}
                        </span>
                        {detail ? (
                          <span className="block truncate text-[12.5px] text-ink-3">{detail}</span>
                        ) : null}
                      </span>
                      <time
                        dateTime={n.createdAt}
                        title={formatDateTime(n.createdAt)}
                        className="shrink-0 text-[12px] text-ink-3 tabular-nums"
                      >
                        {formatRelative(n.createdAt, new Date(now))}
                      </time>
                      {isUnread ? (
                        <span
                          aria-label="Sin leer"
                          className="mt-1.5 size-2 shrink-0 rounded-full bg-accent"
                        />
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
            {query.hasNextPage ? (
              <TableFooter className="justify-center">
                <Button
                  variant="ghost"
                  size="sm"
                  loading={query.isFetchingNextPage}
                  onClick={() => void query.fetchNextPage()}
                >
                  Cargar más
                </Button>
              </TableFooter>
            ) : null}
          </>
        )}
      </section>
    </div>
  );
}
