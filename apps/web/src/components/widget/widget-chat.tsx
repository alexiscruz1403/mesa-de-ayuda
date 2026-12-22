'use client';

import type { WidgetSession } from '@helpdesk/shared';
import { useQueryClient } from '@tanstack/react-query';
import { MessageCircleOff, X } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useSettings } from '@/components/chat/uploads';
import { EmptyState } from '@/components/empty-state';
import { Logo } from '@/components/logo';
import { QueryError } from '@/components/query-state';
import { MessagesSkeleton } from '@/components/skeletons';
import { Button } from '@/components/ui/button';
import { queryKeys } from '@/lib/query-keys';
import { WidgetConversationView } from './widget-conversation';
import { WidgetStartForm } from './widget-start-form';
import { readToken, saveToken } from './widget-storage';

/** The site that opened the widget is unknown, so these signals carry no content. */
export function tellHost(signal: 'helpdesk:close' | 'helpdesk:message') {
  if (window.parent !== window) window.parent.postMessage(signal, '*');
}

const noSubscription = () => () => undefined;

/** Chat widget (stage 7): a short form, then the live conversation of that ticket. */
export function WidgetChat() {
  const queryClient = useQueryClient();
  const settings = useSettings();
  const embedded = useSyncExternalStore(
    noSubscription,
    () => window.parent !== window,
    () => false,
  );
  // `undefined` until the browser reads its storage: the server cannot know it.
  const stored = useSyncExternalStore(noSubscription, readToken, () => undefined);
  const [current, setCurrent] = useState<string | null | undefined>(undefined);
  const token = current === undefined ? stored : current;
  const [visitor, setVisitor] = useState({ name: '', email: '' });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') tellHost('helpdesk:close');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  function started(session: WidgetSession, who: { name: string; email: string }) {
    const { token: next, ...conversation } = session;
    queryClient.setQueryData(queryKeys.widget(next), conversation);
    saveToken(next);
    setVisitor(who);
    setCurrent(next);
  }

  function reset() {
    saveToken(null);
    setCurrent(null);
  }

  return (
    <main className="flex h-dvh flex-col bg-bg">
      <header className="flex h-[56px] shrink-0 items-center gap-2.5 bg-surface px-4 shadow-[0_1px_0_var(--line)]">
        <Logo className="size-7 text-[13px]" />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[14px] leading-tight font-semibold">
            {settings.data?.companyName ?? 'Soporte'}
          </h1>
          <p className="text-[12px] leading-tight text-ink-3">Chat de soporte</p>
        </div>
        {embedded ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Cerrar el chat"
            onClick={() => tellHost('helpdesk:close')}
          >
            <X />
          </Button>
        ) : null}
      </header>
      {token === undefined || (!token && settings.isPending) ? (
        <div className="p-4">
          <MessagesSkeleton />
        </div>
      ) : token ? (
        <WidgetConversationView key={token} token={token} onReset={reset} />
      ) : settings.isError ? (
        <div className="p-4">
          <QueryError error={settings.error} onRetry={() => void settings.refetch()} />
        </div>
      ) : settings.data?.widgetEnabled ? (
        <WidgetStartForm initial={visitor} onStarted={started} />
      ) : (
        <div className="grid flex-1 place-items-center">
          <EmptyState
            icon={MessageCircleOff}
            title="El chat no está disponible"
            description="Probá de nuevo más tarde o escribinos por otro medio."
          />
        </div>
      )}
    </main>
  );
}
