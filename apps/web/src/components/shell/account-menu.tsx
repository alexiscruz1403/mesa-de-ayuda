'use client';

import { type PresenceStatus, type User, presenceStatuses } from '@helpdesk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LogOut, MonitorDown } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { installApp } from '@/components/pwa/install-app';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { apiFetch } from '@/lib/api-client';
import { useSession } from '@/lib/auth/auth-provider';
import { roleLabels } from '@/lib/labels';
import { useInstallMode } from '@/lib/pwa/install';
import { queryKeys } from '@/lib/query-keys';
import { requestLeave } from '@/lib/unsaved';
import { cn } from '@/lib/utils';

export const presenceLabels: Record<PresenceStatus, string> = {
  online: 'En línea',
  away: 'Ausente',
  offline: 'Desconectado',
};

export const presenceDot: Record<PresenceStatus, string> = {
  online: 'bg-ok',
  away: 'bg-warn',
  offline: 'bg-ink-3',
};

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return (
    (parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : '')
  ).toUpperCase();
}

/** Avatar with initials and the user menu: presence (staff) and sign out (DESIGN §5.1). */
export function AccountMenu() {
  const { user, logout } = useSession();
  const installMode = useInstallMode();
  const router = useRouter();
  const queryClient = useQueryClient();
  // Real presence: the socket sets it online on connect; `presence:changed` keeps this cache fresh.
  const me = useQuery({
    queryKey: queryKeys.me,
    queryFn: () => apiFetch<User>('/users/me'),
    enabled: user?.kind === 'staff',
  });
  const presence: PresenceStatus = me.data?.presence ?? 'offline';
  const changePresence = useMutation({
    mutationFn: (next: PresenceStatus) =>
      apiFetch<User>('/users/me/presence', { method: 'PATCH', json: { presence: next } }),
    onSuccess: (updated) => queryClient.setQueryData(queryKeys.me, updated),
    onError: () => toast.error('No pudimos cambiar tu estado. Probá de nuevo.'),
  });

  if (!user) return null;
  const isStaff = user.kind === 'staff';

  async function signOut() {
    await logout();
    router.replace('/login');
    router.refresh();
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Tu cuenta"
        className="relative grid size-[34px] place-items-center rounded-full outline-none focus-visible:shadow-focus"
      >
        <span className="grid size-[30px] place-items-center rounded-full bg-surface-3 text-[11.5px] font-semibold text-ink-2 shadow-ring">
          {initials(user.fullName)}
        </span>
        {isStaff ? (
          <span
            aria-hidden
            className={cn(
              'absolute right-0.5 bottom-0.5 size-2.5 rounded-full ring-2 ring-bg',
              presenceDot[presence],
            )}
          />
        ) : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-[240px]">
        <DropdownMenuLabel>
          <span className="block truncate text-[13.5px] font-semibold">{user.fullName}</span>
          <span className="block truncate text-[12.5px] font-normal text-ink-3">{user.email}</span>
          <span className="mt-1 block text-[12px] font-medium text-ink-2">
            {roleLabels[user.role]}
          </span>
        </DropdownMenuLabel>
        {isStaff ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuRadioGroup
              value={presence}
              onValueChange={(value) => changePresence.mutate(value as PresenceStatus)}
            >
              {presenceStatuses.map((status) => (
                <DropdownMenuRadioItem key={status} value={status}>
                  <span aria-hidden className={cn('size-2 rounded-full', presenceDot[status])} />
                  {presenceLabels[status]}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </>
        ) : null}
        <DropdownMenuSeparator />
        {installMode ? (
          <DropdownMenuItem onSelect={() => void installApp(user.role)}>
            <MonitorDown />
            Instalar la app
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onSelect={() => requestLeave(() => void signOut())}>
          <LogOut />
          Cerrar sesión
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
