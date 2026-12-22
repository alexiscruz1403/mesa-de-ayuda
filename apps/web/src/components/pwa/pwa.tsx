'use client';

import type { Role } from '@helpdesk/shared';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { savePages } from '@/components/offline/prefetch';
import { useSession } from '@/lib/auth/auth-provider';
import { isOffline } from '@/lib/offline/connection';
import { manifestPath } from '@/lib/pwa/apps';
import { setInstallRole } from '@/lib/pwa/install';
import { InstallBanner } from './install-banner';
import { IosGuide } from './ios-guide';

/** Makes the console and the portal installable as the app of the signed-in role. */
export function Pwa() {
  const { user } = useSession();
  return user ? <RolePwa role={user.role} /> : null;
}

function RolePwa({ role }: { role: Role }) {
  const pathname = usePathname();
  useEffect(() => setInstallRole(role), [role]);

  useEffect(() => {
    // Only to open without a connection; without it (or on plain http) the rest works the same.
    navigator.serviceWorker?.register('/sw.js').catch(() => undefined);
  }, []);

  // What the person visited opens later without a connection.
  useEffect(() => {
    if (!isOffline()) void savePages([pathname]);
  }, [pathname]);

  return (
    <>
      {/* React moves it to <head>. The browser reads it again when it changes. */}
      <link rel="manifest" href={manifestPath(role)} />
      <InstallBanner role={role} />
      <IosGuide role={role} />
    </>
  );
}
