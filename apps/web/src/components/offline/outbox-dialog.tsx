'use client';

import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { formatDateTime } from '@/lib/labels';
import { useOffline } from '@/lib/offline/connection';
import { type OutboxItem, discardItem, retryItem, useOutbox } from '@/lib/offline/outbox';

const titleOf = (item: OutboxItem) =>
  item.kind === 'ticket'
    ? `Ticket nuevo: ${item.payload.subject}`
    : `${item.payload.isInternal ? 'Nota interna' : 'Mensaje'} en #${item.number}`;
const textOf = (item: OutboxItem) =>
  item.kind === 'ticket' ? item.payload.description : (item.payload.body ?? '');

async function copy(item: OutboxItem) {
  try {
    await navigator.clipboard.writeText(textOf(item));
    toast.success('Copiaste el texto');
  } catch {
    toast.error('No pudimos copiar el texto. Seleccionalo a mano.');
  }
}

/** Everything written without a connection that has not arrived yet. */
export function OutboxDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { items, sendingId } = useOutbox();
  const offline = useOffline();
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Envíos pendientes"
      description="Se envían solos, en este orden, cuando hay conexión."
    >
      <ul className="flex flex-col gap-2">
        {items.map((item) => (
          <li key={item.id} className="rounded-lg p-3 shadow-ring">
            <p className="flex items-baseline justify-between gap-3">
              <b className="min-w-0 truncate text-[13.5px] font-semibold">{titleOf(item)}</b>
              <time dateTime={item.createdAt} className="shrink-0 text-[12px] text-ink-3">
                {formatDateTime(item.createdAt)}
              </time>
            </p>
            <p className="mt-1 line-clamp-4 text-[13px] break-words whitespace-pre-wrap text-ink-2">
              {textOf(item)}
            </p>
            {item.status === 'failed' ? (
              <p className="mt-2 text-[12.5px] text-bad-ink">No se pudo enviar: {item.error}</p>
            ) : null}
            <div className="mt-2 flex flex-wrap gap-2">
              {item.status === 'failed' ? (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={offline}
                  onClick={() => void retryItem(item)}
                >
                  Reintentar
                </Button>
              ) : null}
              <Button variant="ghost" size="sm" onClick={() => void copy(item)}>
                Copiar texto
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={item.id === sendingId}
                onClick={() => void discardItem(item)}
              >
                Descartar
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
