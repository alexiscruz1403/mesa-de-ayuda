'use client';

import type { Department, Team } from '@helpdesk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Layers, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PageHeader } from '@/components/page-header';
import { NoResults, NotSaved, QueryError } from '@/components/query-state';
import { OptionsSkeleton, TeamsSkeleton } from '@/components/skeletons';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api-client';
import { useSession } from '@/lib/auth/auth-provider';
import { errorMessage } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';
import { cn } from '@/lib/utils';
import { DepartmentDialog } from './department-dialog';
import { TeamCard } from './team-card';
import { TeamDialog } from './team-dialog';

/** RF-28 / RF-29: departments on the left, their teams and members on the right. */
export function TeamsScreen() {
  const { can } = useSession();
  const queryClient = useQueryClient();
  const isAdmin = can('departments:manage');
  const departments = useQuery({
    queryKey: queryKeys.departments,
    queryFn: () => apiFetch<Department[]>('/departments'),
  });
  const teams = useQuery({ queryKey: queryKeys.teams, queryFn: () => apiFetch<Team[]>('/teams') });

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected =
    departments.data?.find((d) => d.id === selectedId) ?? departments.data?.[0] ?? null;
  const departmentTeams = teams.data?.filter((t) => t.departmentId === selected?.id) ?? [];

  const [departmentDialog, setDepartmentDialog] = useState<{
    open: boolean;
    department: Department | null;
  }>({
    open: false,
    department: null,
  });
  const [teamDialogOpen, setTeamDialogOpen] = useState(false);
  const [deleting, setDeleting] = useState<Department | null>(null);

  const removeDepartment = useMutation({
    mutationFn: (department: Department) =>
      apiFetch(`/departments/${department.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Departamento eliminado');
      setDeleting(null);
      setSelectedId(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.departments });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  if (departments.isError || teams.isError) {
    return (
      <>
        <PageHeader
          title="Departamentos y equipos"
          refresh={[queryKeys.departments, queryKeys.teams]}
        />
        <section className="rounded-lg bg-surface shadow-ring">
          <QueryError
            error={departments.error ?? teams.error}
            onRetry={() => {
              void departments.refetch();
              void teams.refetch();
            }}
          />
        </section>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Departamentos y equipos"
        refresh={[queryKeys.departments, queryKeys.teams]}
        actions={
          isAdmin ? (
            <Button
              variant="secondary"
              onClick={() => setDepartmentDialog({ open: true, department: null })}
            >
              <Plus aria-hidden />
              Nuevo departamento
            </Button>
          ) : null
        }
      />
      <div className="grid gap-4 md:grid-cols-[260px_minmax(0,1fr)]">
        <nav aria-label="Departamentos" className="h-fit rounded-lg bg-surface p-1.5 shadow-ring">
          {departments.isPending && departments.isPaused ? (
            <NotSaved />
          ) : departments.isPending ? (
            <OptionsSkeleton />
          ) : departments.data.length === 0 ? (
            <p className="px-3 py-4 text-[13px] text-ink-3">Todavía no hay departamentos.</p>
          ) : (
            <ul className="flex flex-col gap-0.5">
              {departments.data.map((department) => {
                const active = department.id === selected?.id;
                return (
                  <li key={department.id}>
                    <button
                      type="button"
                      aria-current={active ? 'true' : undefined}
                      onClick={() => setSelectedId(department.id)}
                      className={cn(
                        'flex w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-[13.5px] transition-colors duration-100',
                        active
                          ? 'bg-surface-3 font-medium text-ink'
                          : 'text-ink-2 hover:bg-hover hover:text-ink',
                      )}
                    >
                      <span className="truncate">{department.name}</span>
                      <span className="text-[12px] text-ink-3">{department.teamCount}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </nav>

        <section
          aria-label={selected ? `Equipos de ${selected.name}` : 'Equipos'}
          className="min-w-0"
        >
          {selected ? (
            <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-[15px] font-semibold">{selected.name}</h2>
                {selected.description ? (
                  <p className="text-[13px] text-ink-2">{selected.description}</p>
                ) : null}
              </div>
              {isAdmin ? (
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setDepartmentDialog({ open: true, department: selected })}
                  >
                    <Pencil aria-hidden />
                    Editar
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setDeleting(selected)}>
                    <Trash2 aria-hidden />
                    Eliminar
                  </Button>
                  <Button size="sm" onClick={() => setTeamDialogOpen(true)}>
                    <Plus aria-hidden />
                    Nuevo equipo
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}

          {teams.isPending || (departments.isPending && departments.isPaused) ? (
            <NotSaved />
          ) : departments.isPending ? (
            <TeamsSkeleton />
          ) : !selected || departmentTeams.length === 0 ? (
            <div className="rounded-lg bg-surface shadow-ring">
              <NoResults
                icon={Layers}
                title={
                  selected ? 'Este departamento no tiene equipos' : 'Creá el primer departamento'
                }
                description={
                  isAdmin
                    ? selected
                      ? 'Los equipos agrupan a los agentes que atienden los tickets del departamento.'
                      : 'Por ejemplo: Soporte técnico, Ventas o Facturación.'
                    : 'Un administrador puede crearlos.'
                }
              />
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {departmentTeams.map((team) => (
                <TeamCard key={team.id} team={team} />
              ))}
            </div>
          )}
        </section>
      </div>

      {isAdmin ? (
        <>
          <DepartmentDialog
            open={departmentDialog.open}
            department={departmentDialog.department}
            onOpenChange={(open) => setDepartmentDialog((s) => ({ ...s, open }))}
            onSaved={(department) => setSelectedId(department.id)}
          />
          {selected ? (
            <TeamDialog
              open={teamDialogOpen}
              onOpenChange={setTeamDialogOpen}
              department={selected}
            />
          ) : null}
          <ConfirmDialog
            open={deleting !== null}
            onOpenChange={(open) => !open && setDeleting(null)}
            title={`¿Eliminar ${deleting?.name ?? ''}?`}
            description={
              deleting && deleting.teamCount > 0
                ? 'Tiene equipos: eliminalos primero.'
                : 'El departamento se borra definitivamente.'
            }
            confirmLabel="Eliminar"
            pendingLabel="Eliminando…"
            pending={removeDepartment.isPending}
            onConfirm={() => deleting && removeDepartment.mutate(deleting)}
          />
        </>
      ) : null}
    </>
  );
}
