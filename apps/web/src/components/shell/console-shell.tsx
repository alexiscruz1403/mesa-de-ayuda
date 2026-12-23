'use client';

import { Menu, Plus, Search, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Fragment, type ReactNode, useEffect, useState } from 'react';
import { Logo } from '@/components/logo';
import { NotificationBell } from '@/components/notifications/notification-bell';
import { OfflineBanner } from '@/components/offline/offline-banner';
import { Pwa } from '@/components/pwa/pwa';
import { ThemeToggle } from '@/components/theme-toggle';
import { Button } from '@/components/ui/button';
import { Tooltip } from '@/components/ui/tooltip';
import { useSession } from '@/lib/auth/auth-provider';
import { RequireSession } from '@/lib/auth/require-session';
import { useOffline } from '@/lib/offline/connection';
import { usePendingLeave } from '@/lib/unsaved';
import { cn } from '@/lib/utils';
import { AccountMenu } from './account-menu';
import { type NavGroup, isActive, navForRole } from './nav';
import { ShellSkeleton } from './shell-skeleton';

/** 64 px icon rail, visible from 920 px up. */
function Rail({ pathname, groups }: { pathname: string; groups: NavGroup[] }) {
  return (
    <nav
      aria-label="Navegación principal"
      className="fixed inset-y-0 left-0 z-20 hidden w-[var(--nav-w)] flex-col items-center gap-1 bg-bg-nav py-3 shadow-[1px_0_0_var(--line)] nav:flex"
    >
      <Link
        href="/app/inbox"
        aria-label="Mesa de ayuda, ir a la bandeja"
        className="mb-3 rounded-md"
      >
        <Logo />
      </Link>
      {groups.map((group, index) => (
        <Fragment key={group.id}>
          {index > 0 ? (
            <div
              aria-hidden
              className={cn('my-2 h-px w-8 bg-line', group.id === 'portal' && 'mt-auto')}
            />
          ) : null}
          {group.items.map((item) => {
            const active = isActive(pathname, item.href);
            return (
              <Tooltip key={item.href} label={item.label}>
                <Link
                  href={item.href}
                  aria-label={item.label}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'grid size-10 place-items-center rounded-md text-ink-2 transition-[background-color,color,transform] duration-100 ease-out active:scale-[.97]',
                    active ? 'bg-surface text-ink shadow-ring' : 'hover:bg-hover hover:text-ink',
                  )}
                >
                  <item.icon aria-hidden className="size-[18px]" strokeWidth={1.75} />
                </Link>
              </Tooltip>
            );
          })}
        </Fragment>
      ))}
    </nav>
  );
}

/** Under 920 px the rail becomes a 264 px drawer with labels (DESIGN §13). */
function Drawer({
  open,
  onClose,
  pathname,
  groups,
}: {
  open: boolean;
  onClose: () => void;
  pathname: string;
  groups: NavGroup[];
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <div className="nav:hidden" inert={!open}>
      <button
        type="button"
        aria-label="Cerrar menú"
        tabIndex={-1}
        onClick={onClose}
        className={cn(
          'fixed inset-0 z-30 bg-backdrop transition-opacity duration-300 ease-out',
          open ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
      />
      <nav
        aria-label="Navegación principal"
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex w-[264px] flex-col gap-0.5 overflow-y-auto bg-bg-nav p-3 shadow-pop transition-transform duration-300 ease-drawer',
          open ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="mb-3 flex items-center justify-between">
          <span className="flex items-center gap-2.5 font-semibold">
            <Logo />
            Mesa de ayuda
          </span>
          <Button variant="ghost" size="icon" aria-label="Cerrar menú" onClick={onClose}>
            <X />
          </Button>
        </div>
        {groups.map((group, index) => (
          <Fragment key={group.id}>
            {index > 0 ? <div aria-hidden className="mx-2 my-2 h-px bg-line" /> : null}
            {group.items.map((item) => {
              const active = isActive(pathname, item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onClose}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex h-10 items-center gap-3 rounded-md px-3 text-[14px] text-ink-2 transition-colors duration-100',
                    active
                      ? 'bg-surface font-medium text-ink shadow-ring'
                      : 'hover:bg-hover hover:text-ink',
                  )}
                >
                  <item.icon aria-hidden className="size-[18px]" strokeWidth={1.75} />
                  {item.label}
                </Link>
              );
            })}
          </Fragment>
        ))}
      </nav>
    </div>
  );
}

/** 56 px translucent header: search, new ticket, notifications and user menu (DESIGN §5.1). */
function Header({ onOpenMenu }: { onOpenMenu: () => void }) {
  return (
    <header className="sticky top-0 z-10 flex h-[var(--header-h)] items-center gap-2 bg-bg/85 px-[var(--pad)] shadow-[0_1px_0_var(--line)] backdrop-blur-[10px] backdrop-saturate-[1.6]">
      <Button
        variant="ghost"
        size="icon"
        aria-label="Abrir menú"
        className="nav:hidden"
        onClick={onOpenMenu}
      >
        <Menu />
      </Button>
      {/* Global search arrives with the inbox (stage 2). */}
      <button
        type="button"
        disabled
        className="hidden h-[34px] w-full max-w-[440px] items-center gap-2 rounded-[10px] bg-surface px-3 text-[13.5px] text-ink-3 shadow-control disabled:cursor-not-allowed sm:flex"
      >
        <Search aria-hidden className="size-4" strokeWidth={1.75} />
        <span className="flex-1 text-left">Buscar tickets, clientes o #número</span>
        <kbd className="rounded-[5px] bg-surface-3 px-1.5 py-0.5 text-ink-2">Ctrl K</kbd>
      </button>
      <div className="ml-auto flex items-center gap-1">
        <Button asChild size="md" className="mr-1">
          <Link href="/app/tickets/new">
            <Plus aria-hidden />
            <span className="max-sm:sr-only">Nuevo ticket</span>
          </Link>
        </Button>
        <NotificationBell />
        <ThemeToggle />
        <AccountMenu />
      </div>
    </header>
  );
}

/** The inbox and the tickets decide control by control; the other sections can only be read. */
const worksOffline = (pathname: string) =>
  pathname === '/app/inbox' || pathname.startsWith('/app/tickets/');

export function ConsoleShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { user } = useSession();
  const offline = useOffline();
  const [menuOpen, setMenuOpen] = useState(false);
  const groups = user ? navForRole(user.role) : [];

  // The drawer would cover the form (and its errors) after answering the unsaved changes warning.
  const leaving = usePendingLeave() !== null;
  if (leaving && menuOpen) setMenuOpen(false);

  return (
    <div className="min-h-dvh nav:pl-[var(--nav-w)]">
      <Rail pathname={pathname} groups={groups} />
      <Drawer
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        pathname={pathname}
        groups={groups}
      />
      <Header onOpenMenu={() => setMenuOpen(true)} />
      <main id="contenido" className="p-[var(--pad)]">
        <OfflineBanner className="top-[calc(var(--header-h)+8px)]" />
        <Pwa />
        <RequireSession fallback={<ShellSkeleton pathname={pathname} />}>
          {/* Turns off every control inside, and keeps what is written in them. */}
          <fieldset disabled={offline && !worksOffline(pathname)} className="contents">
            {/* A new key per page: each one enters with its own fade (DESIGN §9). */}
            <div key={pathname} className="page-in">
              {children}
            </div>
          </fieldset>
        </RequireSession>
      </main>
    </div>
  );
}
