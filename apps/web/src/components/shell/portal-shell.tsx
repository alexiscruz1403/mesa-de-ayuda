'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { type ReactNode } from 'react';
import { Logo } from '@/components/logo';
import { OfflineBanner } from '@/components/offline/offline-banner';
import { Pwa } from '@/components/pwa/pwa';
import { ThemeToggle } from '@/components/theme-toggle';
import { RequireSession } from '@/lib/auth/require-session';
import { cn } from '@/lib/utils';
import { AccountMenu } from './account-menu';
import { ShellSkeleton } from './shell-skeleton';

/** `short` fits phones under 360 px, where the full labels push the account menu out. */
const links = [
  { label: 'Mis tickets', short: 'Mis tickets', href: '/portal/tickets' },
  { label: 'Nuevo ticket', short: 'Nuevo', href: '/portal/tickets/new' },
];

/** Customer portal: 64 px horizontal header and content up to 1040 px (DESIGN §5.2). */
export function PortalShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-10 bg-bg/85 shadow-[0_1px_0_var(--line)] backdrop-blur-[10px] backdrop-saturate-[1.6]">
        <div className="mx-auto flex h-16 max-w-[1040px] items-center gap-2 px-[var(--pad)]">
          <Link
            href="/portal/tickets"
            className="mr-1 flex shrink-0 items-center gap-2.5 rounded-md font-semibold sm:mr-3"
          >
            <Logo />
            <span className="max-sm:sr-only">Mesa de ayuda</span>
          </Link>
          <nav aria-label="Portal" className="flex items-center gap-1">
            {links.map((link) => {
              const active = pathname === link.href;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={active ? 'page' : undefined}
                  aria-label={link.label}
                  className={cn(
                    'flex h-[34px] items-center rounded-md px-2.5 whitespace-nowrap sm:px-3 text-[13.5px] font-medium transition-colors duration-100',
                    active
                      ? 'bg-surface text-ink shadow-ring'
                      : 'text-ink-2 hover:bg-hover hover:text-ink',
                  )}
                >
                  <span className="max-[359px]:hidden">{link.label}</span>
                  <span aria-hidden className="min-[360px]:hidden">
                    {link.short}
                  </span>
                </Link>
              );
            })}
          </nav>
          <div className="ml-auto flex items-center gap-0.5 sm:gap-1">
            <ThemeToggle />
            <AccountMenu />
          </div>
        </div>
      </header>
      <main id="contenido" className="mx-auto max-w-[1040px] p-[var(--pad)]">
        <OfflineBanner className="top-[72px]" />
        <Pwa />
        <RequireSession fallback={<ShellSkeleton pathname={pathname} />}>
          {/* A new key per page: each one enters with its own fade (DESIGN §9). */}
          <div key={pathname} className="page-in">
            {children}
          </div>
        </RequireSession>
      </main>
    </div>
  );
}
