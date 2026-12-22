'use client';

import type { TimelineItem } from '@helpdesk/shared';
import { CircleAlert, Clock, Lock } from 'lucide-react';
import { MessageBody } from '@/components/chat/message-body';
import { type OutboxItem, useOutbox } from '@/lib/offline/outbox';
import { cn } from '@/lib/utils';

function QueuedStatus({ item }: { item: OutboxItem }) {
  const failed = item.status === 'failed';
  const Icon = failed ? CircleAlert : Clock;
  return (
    <p
      className={cn(
        'mt-1 flex items-center gap-1 text-[11.5px]',
        failed ? 'text-bad-ink' : 'text-ink-3',
      )}
    >
      <Icon aria-hidden className="size-3.5 shrink-0" strokeWidth={1.75} />
      {failed ? `No se pudo enviar: ${item.error}` : 'Se envía al recuperar la conexión'}
    </p>
  );
}

/** Messages of this ticket that have not arrived yet, under the conversation. */
export function QueuedMessages({ number, sent }: { number: number; sent: TimelineItem[] }) {
  const { items } = useOutbox();
  // The socket may bring the message just before it leaves the queue.
  const arrived = new Set(sent.map((i) => i.id));
  const queued = items.filter(
    (i) => i.kind === 'message' && i.number === number && !arrived.has(i.id),
  );
  if (queued.length === 0) return null;
  return (
    <ul aria-label="Mensajes por enviar" className="flex flex-col">
      {queued.map((item) =>
        item.kind === 'message' ? (
          <li key={item.id} className="py-2 pl-[38px]">
            <div
              className={cn(
                'rounded-[14px] px-3.5 py-2.5 outline-dashed outline-1 -outline-offset-1 outline-line-2',
                item.payload.isInternal ? 'bg-note-bg' : 'bg-surface',
              )}
            >
              {item.payload.isInternal ? (
                <p className="mb-1 flex items-center gap-1.5 text-[11.5px] font-semibold text-warn-ink">
                  <Lock aria-hidden className="size-3" strokeWidth={2} />
                  Nota interna
                </p>
              ) : null}
              <MessageBody body={item.payload.body ?? ''} />
            </div>
            <QueuedStatus item={item} />
          </li>
        ) : null,
      )}
    </ul>
  );
}

/** New tickets that have not been created yet, over the lists of tickets. */
export function QueuedTickets() {
  const { items } = useOutbox();
  const queued = items.filter((i) => i.kind === 'ticket');
  if (queued.length === 0) return null;
  return (
    <section aria-label="Tickets por enviar" className="mb-3 rounded-lg bg-surface shadow-ring">
      <h2 className="px-4 pt-3 text-[13px] font-semibold text-ink-2">Por enviar</h2>
      <ul className="divide-y divide-line">
        {queued.map((item) => (
          <li key={item.id} className="px-4 py-2.5">
            <p className="truncate text-[14px] font-medium">{item.payload.subject}</p>
            {item.customerName ? (
              <p className="truncate text-[12.5px] text-ink-3">{item.customerName}</p>
            ) : null}
            <QueuedStatus item={item} />
          </li>
        ))}
      </ul>
    </section>
  );
}
