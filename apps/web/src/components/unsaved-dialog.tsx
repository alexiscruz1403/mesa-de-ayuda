'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import {
  closePending,
  hasUnsavedChanges,
  releaseGuard,
  requestLeave,
  usePendingLeave,
} from '@/lib/unsaved';

/** The part of the Navigation API used here (not in every browser). */
interface TraverseEvent extends Event {
  navigationType: string;
  destination: { key: string; url: string; sameDocument: boolean };
}
type NavigationLike = EventTarget & { traverseTo: (key: string) => void };

/**
 * The only warning about unsaved changes (DESIGN §8). It stops internal links, back and forward,
 * F5 and Ctrl+R. Reloading from the browser's own button or closing the tab only allows the
 * browser's native warning.
 */
export function UnsavedDialog() {
  const router = useRouter();
  const pending = usePendingLeave();
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (hasUnsavedChanges()) event.preventDefault();
    };

    const onClick = (event: MouseEvent) => {
      if (!hasUnsavedChanges() || event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element | null)?.closest?.('a[href]');
      if (!(link instanceof HTMLAnchorElement) || link.target === '_blank') return;
      // `data-unsaved="skip"`: a "Cancelar" link already means discarding.
      if (link.hasAttribute('download') || link.dataset.unsaved === 'skip') return;
      const url = new URL(link.href);
      const { origin, pathname } = window.location;
      if (url.origin !== origin || url.pathname === pathname) return;
      event.preventDefault();
      event.stopPropagation();
      // Clicking again also runs what the link does besides navigating (closing the drawer).
      requestLeave(() =>
        link.isConnected ? link.click() : router.push(url.pathname + url.search),
      );
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const reload =
        event.key === 'F5' || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'r');
      if (!reload || !hasUnsavedChanges()) return;
      event.preventDefault();
      requestLeave(() => window.location.reload());
    };

    const navigation = (window as { navigation?: NavigationLike }).navigation;
    const onNavigate = (raw: Event) => {
      const event = raw as TraverseEvent;
      if (event.navigationType !== 'traverse' || !event.cancelable) return;
      if (!event.destination.sameDocument || !hasUnsavedChanges()) return;
      if (new URL(event.destination.url).pathname === window.location.pathname) return;
      event.preventDefault();
      requestLeave(() => navigation?.traverseTo(event.destination.key));
    };

    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('click', onClick, true);
    window.addEventListener('keydown', onKeyDown, true);
    navigation?.addEventListener('navigate', onNavigate);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('keydown', onKeyDown, true);
      navigation?.removeEventListener('navigate', onNavigate);
    };
  }, [router]);

  const options = pending?.guard.current;

  function leave() {
    if (!pending) return;
    releaseGuard(pending.guard);
    closePending();
    // Once the warning is gone; otherwise the focus goes back to the previous screen.
    setTimeout(pending.proceed);
  }

  async function save() {
    setSaving(true);
    const saved = (await options?.onSave?.().catch(() => false)) ?? false;
    setSaving(false);
    if (saved) leave();
    else closePending();
  }

  return (
    <Dialog
      role="alertdialog"
      elevated
      size="sm"
      open={pending !== null}
      onOpenChange={(open) => {
        if (!open && !saving) closePending();
      }}
      title="Tenés cambios sin guardar"
      description="Si salís ahora, se pierde lo que escribiste."
      footerClassName="flex-wrap"
      footer={
        <>
          <Button variant="ghost" disabled={saving} onClick={closePending}>
            Cancelar
          </Button>
          <Button
            variant={options?.onSave ? 'secondary' : 'danger'}
            disabled={saving}
            onClick={() => {
              options?.onDiscard?.();
              leave();
            }}
          >
            Salir sin guardar
          </Button>
          {options?.onSave ? (
            <Button loading={saving} onClick={() => void save()}>
              {saving ? 'Guardando…' : (options.saveLabel ?? 'Guardar')}
            </Button>
          ) : null}
        </>
      }
    />
  );
}
