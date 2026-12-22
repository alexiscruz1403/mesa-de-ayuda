'use client';

import {
  type AssignStrategy,
  type Page,
  type Team,
  type User,
  assignStrategies,
} from '@helpdesk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Crown, Trash2, UserMinus, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { presenceDot, presenceLabels } from '@/components/shell/account-menu';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/field';
import { Skeleton, SkeletonGroup } from '@/components/ui/skeleton';
import { apiFetch } from '@/lib/api-client';
import { useSession } from '@/lib/auth/auth-provider';
import { errorMessage } from '@/lib/errors';
import { roleLabels, strategyLabels } from '@/lib/labels';
import { queryKeys } from '@/lib/query-keys';
import { cn } from '@/lib/utils';

/** A team with its strategy and members. Admins manage any team; supervisors the ones they lead. */
export function TeamCard({ team }: { team: Team }) {
  const { user, can } = useSession();
  const queryClient = useQueryClient();
  const isLead = team.members.some((m) => m.userId === user?.id && m.isLead);
  const canManage = can('teams:update') && (user?.role === 'admin' || isLead);
  const canDelete = canManage;
  const [adding, setAdding] = useState(false);
  const [candidate, setCandidate] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.teams });
    void queryClient.invalidateQueries({ queryKey: queryKeys.departments });
    void queryClient.invalidateQueries({ queryKey: queryKeys.usersAll });
  };

  const staff = useQuery({
    queryKey: queryKeys.users({ isActive: 'true', limit: 100 }),
    queryFn: () => apiFetch<Page<User>>('/users?isActive=true&limit=100'),
    enabled: adding,
  });
  const candidates =
    staff.data?.data.filter((u) => !team.members.some((m) => m.userId === u.id)) ?? [];

  const update = useMutation({
    mutationFn: (assignStrategy: AssignStrategy) =>
      apiFetch<Team>(`/teams/${team.id}`, { method: 'PATCH', json: { assignStrategy } }),
    onSuccess: () => {
      toast.success('Estrategia actualizada');
      refresh();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const addMember = useMutation({
    mutationFn: (input: { userId: string; isLead: boolean }) =>
      apiFetch<Team>(`/teams/${team.id}/members`, { method: 'POST', json: input }),
    onSuccess: () => {
      setAdding(false);
      setCandidate('');
      refresh();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const removeMember = useMutation({
    mutationFn: (userId: string) =>
      apiFetch<Team>(`/teams/${team.id}/members/${userId}`, { method: 'DELETE' }),
    onSuccess: refresh,
    onError: (error) => toast.error(errorMessage(error)),
  });

  const removeTeam = useMutation({
    mutationFn: () => apiFetch(`/teams/${team.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success(`Eliminamos el equipo ${team.name}`);
      setConfirmDelete(false);
      refresh();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  return (
    <article className="rounded-lg bg-surface shadow-ring">
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 font-semibold">
            {team.name}
            {isLead ? <Badge tone="info">Liderás este equipo</Badge> : null}
          </h3>
          <p className="text-[12.5px] text-ink-3">
            {team.members.length} {team.members.length === 1 ? 'miembro' : 'miembros'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {canManage ? (
            <label className="flex items-center gap-2 text-[12.5px] text-ink-3">
              Asignación
              <Select
                className="h-[30px] w-auto text-[13px]"
                value={team.assignStrategy}
                disabled={update.isPending}
                onChange={(e) => update.mutate(e.target.value as AssignStrategy)}
              >
                {assignStrategies.map((s) => (
                  <option key={s} value={s}>
                    {strategyLabels[s]}
                  </option>
                ))}
              </Select>
            </label>
          ) : (
            <Badge>{strategyLabels[team.assignStrategy]}</Badge>
          )}
          {canDelete ? (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Eliminar el equipo ${team.name}`}
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 />
            </Button>
          ) : null}
        </div>
      </header>

      {team.members.length > 0 ? (
        <ul>
          {team.members.map((member) => (
            <li
              key={member.userId}
              className="flex h-[46px] items-center gap-3 px-4 shadow-[0_-1px_0_var(--line)]"
            >
              <span
                aria-label={presenceLabels[member.presence]}
                title={presenceLabels[member.presence]}
                className={cn('size-2 shrink-0 rounded-full', presenceDot[member.presence])}
              />
              <span className="min-w-0 flex-1">
                <span
                  className={cn(
                    'block truncate text-[13.5px] font-medium',
                    !member.isActive && 'text-ink-3 line-through',
                  )}
                >
                  {member.fullName}
                </span>
              </span>
              <span className="text-[12.5px] text-ink-3 max-sm:hidden">
                {roleLabels[member.role]}
              </span>
              {member.isLead ? (
                <Badge tone="warn">
                  <Crown aria-hidden className="size-3" strokeWidth={1.75} />
                  Líder
                </Badge>
              ) : null}
              {canManage ? (
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={addMember.isPending}
                    onClick={() =>
                      addMember.mutate({ userId: member.userId, isLead: !member.isLead })
                    }
                  >
                    {member.isLead ? 'Quitar líder' : 'Hacer líder'}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Quitar a ${member.fullName} del equipo`}
                    disabled={removeMember.isPending}
                    onClick={() => removeMember.mutate(member.userId)}
                  >
                    <UserMinus />
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-4 py-3 text-[13px] text-ink-3 shadow-[0_-1px_0_var(--line)]">
          Todavía no tiene miembros.
        </p>
      )}

      {canManage ? (
        <footer className="px-4 py-3 shadow-[0_-1px_0_var(--line)]">
          {adding ? (
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (candidate) addMember.mutate({ userId: candidate, isLead: false });
              }}
            >
              {staff.isPending ? (
                <SkeletonGroup className="w-full max-w-[320px]">
                  <Skeleton className="h-[34px]" />
                </SkeletonGroup>
              ) : (
                <Select
                  aria-label="Usuario a agregar"
                  className="h-[34px] max-w-[320px]"
                  value={candidate}
                  autoFocus
                  onChange={(e) => setCandidate(e.target.value)}
                >
                  <option value="">Elegí un usuario</option>
                  {candidates.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.fullName} · {roleLabels[u.role]}
                    </option>
                  ))}
                </Select>
              )}
              <Button type="submit" disabled={!candidate} loading={addMember.isPending}>
                {addMember.isPending ? 'Agregando…' : 'Agregar'}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setAdding(false)}>
                Cancelar
              </Button>
            </form>
          ) : (
            <Button variant="ghost" size="sm" onClick={() => setAdding(true)}>
              <UserPlus aria-hidden />
              Agregar miembro
            </Button>
          )}
        </footer>
      ) : null}

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`¿Eliminar el equipo ${team.name}?`}
        description="Se quitan sus miembros del equipo. Las cuentas de los usuarios no cambian."
        confirmLabel="Eliminar equipo"
        pendingLabel="Eliminando…"
        pending={removeTeam.isPending}
        onConfirm={() => removeTeam.mutate()}
      />
    </article>
  );
}
