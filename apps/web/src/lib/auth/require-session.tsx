'use client';

import type { Role } from '@helpdesk/shared';
import { usePathname, useRouter } from 'next/navigation';
import { type ReactNode, useEffect } from 'react';
import { useOfflineReady } from '@/lib/offline/ready';
import { canVisit, homeFor } from './routes';
import { useSession } from './auth-provider';

/**
 * Client guard for /app and /portal: the proxy already redirected by the hint cookie; this
 * covers an expired session or a role change while the page is open.
 */
export function RequireSession({
  children,
  fallback,
}: {
  children: ReactNode;
  fallback: ReactNode;
}) {
  const { status, user } = useSession();
  const ready = useOfflineReady();
  const pathname = usePathname();
  const router = useRouter();
  const role: Role | undefined = user?.role;
  const allowed = role ? canVisit(role, pathname) : false;

  useEffect(() => {
    if (status === 'signed-out') {
      router.replace('/login');
    } else if (status === 'anonymous') {
      router.replace(`/login?expired=1&next=${encodeURIComponent(pathname)}`);
    } else if (status === 'authenticated' && role && !allowed) {
      router.replace(homeFor(role));
    }
  }, [status, role, allowed, pathname, router]);

  if (status !== 'authenticated' || !allowed || !ready) return fallback;
  return children;
}
