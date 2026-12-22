'use client';

import type { Role } from '@helpdesk/shared';
import { useEffect } from 'react';
import { useSession } from '@/lib/auth/auth-provider';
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
  useEffect(() => setInstallRole(role), [role]);

  useEffect(() => {
    // Only for the offline page; without it (or on plain http) everything else works the same.
    navigator.serviceWorker?.register('/sw.js').catch(() => undefined);
  }, []);

  return (
    <>
      {/* React moves it to <head>. The browser reads it again when it changes. */}
      <link rel="manifest" href={manifestPath(role)} />
      <InstallBanner role={role} />
      <IosGuide role={role} />
    </>
  );
}
