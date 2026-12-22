'use client';

import type { Message, TicketDetail } from '@helpdesk/shared';
import { useQueryClient } from '@tanstack/react-query';
import { WifiOff } from 'lucide-react';
import { QueuedMessages } from '@/components/offline/queued';
import { NotSaved, QueryError } from '@/components/query-state';
import { MessagesSkeleton } from '@/components/skeletons';
import { useTimeline } from '@/components/tickets/use-ticket';
import { useSession } from '@/lib/auth/auth-provider';
import { useOffline } from '@/lib/offline/connection';
import { MessageComposer } from './composer';
import { Conversation, type Perspective, TypingIndicator } from './conversation';
import { mergeMessages, useMarkRead, useReads, useTicketRoom } from './use-ticket-room';

/**
 * The live ticket thread (RF-19 to RF-21, RF-44), shared by the console and the portal. The portal
 * gets the same conversation without internal notes (the API filters them).
 */
export function TicketConversation({
  ticket,
  perspective,
}: {
  ticket: TicketDetail;
  perspective: Perspective;
}) {
  const { user } = useSession();
  const offline = useOffline();
  const queryClient = useQueryClient();
  const timeline = useTimeline(ticket.number);
  const reads = useReads(ticket.number);
  const { typists, connected } = useTicketRoom(ticket, user?.id);

  const lastFromOthers = timeline.data?.findLast(
    (i): i is Extract<typeof i, { kind: 'message' }> =>
      i.kind === 'message' &&
      (perspective === 'staff' ? i.author.type === 'customer' : i.author.type !== 'customer'),
  );
  useMarkRead(ticket, lastFromOthers);

  const visibleTypists =
    perspective === 'customer' ? typists.filter((t) => !t.isInternal) : typists;

  return (
    <section
      aria-label="Conversación"
      className="flex flex-col gap-2 rounded-lg bg-surface px-5 pt-2 pb-4 shadow-ring"
    >
      <header className="flex items-center justify-between pt-2">
        <h2 className="text-[14px] font-semibold">Conversación</h2>
        {!connected && !offline ? (
          <span className="flex items-center gap-1.5 text-[12px] text-ink-3" role="status">
            <WifiOff aria-hidden className="size-3.5" strokeWidth={1.75} />
            Reconectando…
          </span>
        ) : null}
      </header>
      {timeline.isPending && timeline.isPaused ? (
        <NotSaved />
      ) : timeline.isPending ? (
        <MessagesSkeleton />
      ) : timeline.isError ? (
        <QueryError error={timeline.error} onRetry={() => void timeline.refetch()} />
      ) : (
        <>
          <Conversation
            items={timeline.data}
            perspective={perspective}
            reads={reads.data}
            selfId={user?.id}
            onEdited={(message: Message) => mergeMessages(queryClient, ticket.number, [message])}
          />
          <QueuedMessages number={ticket.number} sent={timeline.data} />
        </>
      )}
      <TypingIndicator typists={visibleTypists} />
      <MessageComposer ticket={ticket} perspective={perspective} />
    </section>
  );
}
