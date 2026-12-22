'use client';

import type { Role } from '@helpdesk/shared';
import { Share, SquarePlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { roleApps } from '@/lib/pwa/apps';
import { closeInstallGuide, useInstallGuideOpen } from '@/lib/pwa/install';

const iconClass = 'mx-0.5 inline size-4 align-[-3px]';

/** iPhone and iPad do not let a page start the installation: it only explains the steps. */
export function IosGuide({ role }: { role: Role }) {
  return (
    <Dialog
      size="sm"
      open={useInstallGuideOpen()}
      onOpenChange={(open) => {
        if (!open) closeInstallGuide();
      }}
      title={`Instalá ${roleApps[role].name}`}
      description="En iPhone y iPad se agrega desde el navegador."
      footer={<Button onClick={closeInstallGuide}>Entendido</Button>}
    >
      <ol className="flex list-decimal flex-col gap-2 pl-5 text-[14px]">
        <li>
          Tocá <Share aria-hidden className={iconClass} strokeWidth={1.75} />{' '}
          <strong className="font-semibold">Compartir</strong> en el navegador.
        </li>
        <li>
          Elegí <SquarePlus aria-hidden className={iconClass} strokeWidth={1.75} />{' '}
          <strong className="font-semibold">Agregar a inicio</strong>.
        </li>
        <li>
          Confirmá con <strong className="font-semibold">Agregar</strong>.
        </li>
      </ol>
    </Dialog>
  );
}
