'use client';

import { CircleAlert, LoaderCircle, type LucideIcon, WifiOff } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useOffline } from '@/lib/offline/connection';
import { useOutbox } from '@/lib/offline/outbox';
import { cn } from '@/lib/utils';
import { OutboxDialog } from './outbox-dialog';

const pendingText = (n: number) => (n === 1 ? '1 envío pendiente' : `${n} envíos pendientes`);

/**
 * «Sin conexión», what is on its way after coming back, and what could not be sent (DESIGN §6.11).
 * It stays under the header while scrolling.
 */
export function OfflineBanner({ className }: { className?: string }) {
  const offline = useOffline();
  const { items, sendingId } = useOutbox();
  const [open, setOpen] = useState(false);
  const pending = items.filter((i) => i.status === 'pending').length;
  const failed = items.length - pending;

  let content: { icon: LucideIcon; title: string; detail?: string } | null = null;
  if (offline) {
    content = {
      icon: WifiOff,
      title: 'Sin conexión',
      detail: 'Ves los datos guardados; lo que escribas se envía solo al volver.',
    };
  } else if (failed > 0) {
    content = {
      icon: CircleAlert,
      title: failed === 1 ? 'No pudimos enviar 1 pendiente' : `No pudimos enviar ${failed}`,
    };
  } else if (pending > 0) {
    content = sendingId
      ? { icon: LoaderCircle, title: `Enviando ${pendingText(pending)}…` }
      : { icon: LoaderCircle, title: `${pendingText(pending)}. Reintentamos en unos segundos.` };
  }

  let action: ReactNode = null;
  if (items.length > 0) {
    action = (
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        {offline ? pendingText(items.length) : 'Ver'}
      </Button>
    );
  }

  const Icon = content?.icon;
  return (
    <>
      {/* Always in the page: a live region has to exist before its text changes. */}
      <div role="status" className={cn('sticky z-[9]', className)}>
        {content && Icon ? (
          <div
            className={cn(
              'page-in mb-4 flex min-h-[46px] items-center gap-3 rounded-lg py-2 pr-2 pl-3 shadow-ring sm:pl-4',
              !offline && failed > 0 ? 'bg-bad-soft text-bad-ink' : 'bg-warn-soft text-warn-ink',
            )}
          >
            <Icon
              aria-hidden
              className={cn(
                'size-[18px] shrink-0',
                Icon === LoaderCircle && sendingId && 'animate-spin',
              )}
              strokeWidth={1.75}
            />
            <p className="min-w-0 flex-1 text-[13.5px]">
              <b className="font-semibold">{content.title}</b>
              {content.detail ? (
                <span className="block text-[12.5px] sm:ml-2 sm:inline">{content.detail}</span>
              ) : null}
            </p>
            {action}
          </div>
        ) : null}
      </div>
      <OutboxDialog open={open && items.length > 0} onOpenChange={setOpen} />
    </>
  );
}
