'use client';

import type { Role } from '@helpdesk/shared';
import { MonitorDown, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { roleApps } from '@/lib/pwa/apps';
import { dismissInstall, useInstallDismissed, useInstallMode } from '@/lib/pwa/install';
import { installApp } from './install-app';

/** Offers to install the app of the role (DESIGN §6.10). Closed, it stays in the account menu. */
export function InstallBanner({ role }: { role: Role }) {
  const mode = useInstallMode();
  const dismissed = useInstallDismissed(role);
  if (!mode || dismissed) return null;
  return (
    <section
      aria-label="Instalar la app"
      className="page-in mb-4 flex items-center gap-3 rounded-lg bg-surface py-2.5 pr-2 pl-3 shadow-ring sm:pl-4"
    >
      <MonitorDown
        aria-hidden
        className="size-[18px] shrink-0 text-ink-2 max-[359px]:hidden"
        strokeWidth={1.75}
      />
      <div className="min-w-0 flex-1">
        <p className="text-[13.5px] font-[550]">Instalá {roleApps[role].name}</p>
        <p className="text-[12.5px] text-ink-2 max-sm:hidden">
          Abrila desde tu dispositivo, en su propia ventana y sin buscar la pestaña.
        </p>
      </div>
      <Button variant="secondary" size="sm" onClick={() => void installApp(role)}>
        {mode === 'ios' ? 'Cómo instalar' : 'Instalar'}
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Cerrar el aviso de instalación"
        onClick={() => dismissInstall(role)}
      >
        <X />
      </Button>
    </section>
  );
}
