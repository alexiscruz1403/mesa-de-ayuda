import type { Role } from '@helpdesk/shared';
import { toast } from 'sonner';
import { roleApps } from '@/lib/pwa/apps';
import { install } from '@/lib/pwa/install';

/** Installs the app of the role from the banner or the account menu, and says how it went. */
export async function installApp(role: Role) {
  try {
    if (await install(role)) toast.success(`Instalaste ${roleApps[role].name}`);
  } catch {
    toast.error('No pudimos abrir la instalación. Recargá la página y probá de nuevo.');
  }
}
