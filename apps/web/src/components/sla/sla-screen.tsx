'use client';

import {
  type BusinessHours,
  type SlaPolicy,
  type TicketPriority,
  ticketPriorities,
} from '@helpdesk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Clock, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PageHeader } from '@/components/page-header';
import { NoResults, NotSaved, QueryError } from '@/components/query-state';
import { RowsSkeleton } from '@/components/skeletons';
import { PriorityIndicator } from '@/components/tickets/indicators';
import { Button } from '@/components/ui/button';
import { CardList, ListCard } from '@/components/ui/card-list';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { apiFetch } from '@/lib/api-client';
import { errorMessage } from '@/lib/errors';
import { formatClock, formatMinutes, weekDayLabels, weekDayOrder } from '@/lib/labels';
import { queryKeys } from '@/lib/query-keys';
import { cn } from '@/lib/utils';
import { HoursDialog } from './hours-dialog';
import { PolicyDialog } from './policy-dialog';

const byPriority = [...ticketPriorities].reverse();

/** RF-32, RF-33: SLA policies per priority and the working calendars they use. */
export function SlaScreen() {
  const queryClient = useQueryClient();
  const policies = useQuery({
    queryKey: queryKeys.slaPolicies,
    queryFn: () => apiFetch<SlaPolicy[]>('/sla-policies'),
  });
  const calendars = useQuery({
    queryKey: queryKeys.businessHours,
    queryFn: () => apiFetch<BusinessHours[]>('/business-hours'),
  });
  const [policyDialog, setPolicyDialog] = useState<{
    policy: SlaPolicy | null;
    priority?: TicketPriority;
  } | null>(null);
  const [hoursDialog, setHoursDialog] = useState<{ hours: BusinessHours | null } | null>(null);
  const [deleting, setDeleting] = useState<
    { kind: 'policy'; item: SlaPolicy } | { kind: 'hours'; item: BusinessHours } | null
  >(null);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.slaPolicies });
    void queryClient.invalidateQueries({ queryKey: queryKeys.businessHours });
  };
  const toggle = useMutation({
    mutationFn: (policy: SlaPolicy) =>
      apiFetch<SlaPolicy>(`/sla-policies/${policy.id}`, {
        method: 'PATCH',
        json: { isActive: !policy.isActive },
      }),
    onSuccess: (saved) => {
      toast.success(saved.isActive ? `Activaste ${saved.name}` : `Desactivaste ${saved.name}`);
      invalidate();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  const remove = useMutation({
    mutationFn: (target: NonNullable<typeof deleting>) =>
      apiFetch(
        target.kind === 'policy'
          ? `/sla-policies/${target.item.id}`
          : `/business-hours/${target.item.id}`,
        { method: 'DELETE' },
      ),
    onSuccess: (_data, target) => {
      toast.success(target.kind === 'policy' ? 'Política eliminada' : 'Horario eliminado');
      setDeleting(null);
      invalidate();
    },
    onError: (error) => {
      setDeleting(null);
      toast.error(errorMessage(error));
    },
  });

  const active = (priority: TicketPriority) =>
    policies.data?.find((p) => p.priority === priority && p.isActive) ?? null;
  const inactive = policies.data?.filter((p) => !p.isActive) ?? [];

  return (
    <>
      <PageHeader
        title="SLA y horario"
        refresh={[queryKeys.slaPolicies, queryKeys.businessHours]}
        actions={
          <Button onClick={() => setPolicyDialog({ policy: null })}>
            <Plus aria-hidden />
            Nueva política
          </Button>
        }
      />

      <section className="mb-6 rounded-lg bg-surface shadow-ring">
        <div className="px-4 pt-3 pb-2">
          <h2 className="text-[14px] font-semibold">Políticas por prioridad</h2>
          <p className="text-[12.5px] text-ink-3">
            Cada ticket toma la política activa de su prioridad. Al llegar al 80 % del tiempo pasa a
            «en riesgo» y al vencer se avisa al asignado y al líder del equipo.
          </p>
        </div>
        {policies.isPending && policies.isPaused ? (
          <NotSaved />
        ) : policies.isPending ? (
          <RowsSkeleton rows={4} />
        ) : policies.isError ? (
          <QueryError error={policies.error} onRetry={() => void policies.refetch()} />
        ) : (
          <>
            <CardList>
              {byPriority.map((priority) => {
                const policy = active(priority);
                return policy ? (
                  <PolicyCard
                    key={priority}
                    policy={policy}
                    onEdit={() => setPolicyDialog({ policy })}
                    onToggle={() => toggle.mutate(policy)}
                    onDelete={() => setDeleting({ kind: 'policy', item: policy })}
                    toggling={toggle.isPending && toggle.variables?.id === policy.id}
                  />
                ) : (
                  <ListCard
                    key={priority}
                    title={<PriorityIndicator priority={priority} />}
                    meta="Sin política: estos tickets no tienen vencimiento."
                    actions={
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setPolicyDialog({ policy: null, priority })}
                      >
                        <Plus aria-hidden />
                        Crear
                      </Button>
                    }
                  />
                );
              })}
              {inactive.map((policy) => (
                <PolicyCard
                  key={policy.id}
                  policy={policy}
                  onEdit={() => setPolicyDialog({ policy })}
                  onToggle={() => toggle.mutate(policy)}
                  onDelete={() => setDeleting({ kind: 'policy', item: policy })}
                  toggling={toggle.isPending && toggle.variables?.id === policy.id}
                />
              ))}
            </CardList>
            <Table hideOnMobile>
              <thead>
                <tr>
                  <Th>Prioridad</Th>
                  <Th>Política</Th>
                  <Th>Primera respuesta</Th>
                  <Th>Resolución</Th>
                  <Th>Horario</Th>
                  <Th>
                    <span className="sr-only">Acciones</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {byPriority.map((priority) => {
                  const policy = active(priority);
                  return (
                    <Tr key={priority}>
                      <Td>
                        <PriorityIndicator priority={priority} />
                      </Td>
                      {policy ? (
                        <PolicyCells policy={policy} />
                      ) : (
                        <Td colSpan={4} className="text-ink-3">
                          Sin política: estos tickets no tienen vencimiento.
                        </Td>
                      )}
                      <Td className="text-right whitespace-nowrap">
                        {policy ? (
                          <PolicyActions
                            policy={policy}
                            onEdit={() => setPolicyDialog({ policy })}
                            onToggle={() => toggle.mutate(policy)}
                            onDelete={() => setDeleting({ kind: 'policy', item: policy })}
                            toggling={toggle.isPending && toggle.variables?.id === policy.id}
                          />
                        ) : (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setPolicyDialog({ policy: null, priority })}
                          >
                            <Plus aria-hidden />
                            Crear
                          </Button>
                        )}
                      </Td>
                    </Tr>
                  );
                })}
                {inactive.map((policy) => (
                  <Tr key={policy.id} className="text-ink-3">
                    <Td>
                      <span className="inline-flex h-[22px] items-center rounded-full bg-surface-3 px-2 text-[12px] font-medium">
                        Inactiva
                      </span>
                    </Td>
                    <PolicyCells policy={policy} />
                    <Td className="text-right whitespace-nowrap">
                      <PolicyActions
                        policy={policy}
                        onEdit={() => setPolicyDialog({ policy })}
                        onToggle={() => toggle.mutate(policy)}
                        onDelete={() => setDeleting({ kind: 'policy', item: policy })}
                        toggling={toggle.isPending && toggle.variables?.id === policy.id}
                      />
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </>
        )}
      </section>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-semibold">Horarios laborales</h2>
        <Button variant="secondary" size="sm" onClick={() => setHoursDialog({ hours: null })}>
          <Plus aria-hidden />
          Nuevo horario
        </Button>
      </div>
      {calendars.isPending && calendars.isPaused ? (
        <NotSaved />
      ) : calendars.isPending ? (
        <section className="rounded-lg bg-surface shadow-ring">
          <RowsSkeleton rows={3} />
        </section>
      ) : calendars.isError ? (
        <section className="rounded-lg bg-surface shadow-ring">
          <QueryError error={calendars.error} onRetry={() => void calendars.refetch()} />
        </section>
      ) : calendars.data.length === 0 ? (
        <section className="rounded-lg bg-surface shadow-ring">
          <NoResults
            icon={CalendarClock}
            title="Todavía no hay horarios"
            description="Sin horario, el SLA corre las 24 horas. Creá uno para que solo cuente el tiempo de atención."
          />
        </section>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {calendars.data.map((hours) => (
            <HoursCard
              key={hours.id}
              hours={hours}
              onEdit={() => setHoursDialog({ hours })}
              onDelete={() => setDeleting({ kind: 'hours', item: hours })}
            />
          ))}
        </div>
      )}

      <PolicyDialog
        open={!!policyDialog}
        policy={policyDialog?.policy ?? null}
        priority={policyDialog?.priority}
        calendars={calendars.data ?? []}
        onOpenChange={(open) => !open && setPolicyDialog(null)}
      />
      <HoursDialog
        open={!!hoursDialog}
        hours={hoursDialog?.hours ?? null}
        onOpenChange={(open) => !open && setHoursDialog(null)}
      />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`¿Eliminar ${deleting?.item.name ?? ''}?`}
        description={
          deleting?.kind === 'policy'
            ? 'Los tickets que ya la usan conservan su vencimiento. Esta acción no se puede deshacer.'
            : 'Esta acción no se puede deshacer.'
        }
        confirmLabel="Eliminar"
        pendingLabel="Eliminando…"
        pending={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting)}
      />
    </>
  );
}

/** Mobile card of a policy: tapping it opens the edit dialog. */
function PolicyCard({
  policy,
  onEdit,
  onToggle,
  onDelete,
  toggling,
}: {
  policy: SlaPolicy;
  onEdit: () => void;
  onToggle: () => void;
  onDelete: () => void;
  toggling: boolean;
}) {
  return (
    <ListCard
      onOpen={onEdit}
      openLabel={`Editar ${policy.name}`}
      muted={!policy.isActive}
      title={policy.name}
      meta={
        <>
          <span className="block">
            Primera respuesta {formatMinutes(policy.firstResponseMinutes)} · Resolución{' '}
            {formatMinutes(policy.resolutionMinutes)}
          </span>
          <span className="block">{policy.businessHours?.name ?? '24/7'}</span>
        </>
      }
      badges={
        <>
          <PriorityIndicator priority={policy.priority} />
          {policy.isActive ? null : (
            <span className="inline-flex h-[22px] items-center rounded-full bg-surface-3 px-2 text-[12px] font-medium text-ink-3">
              Inactiva
            </span>
          )}
        </>
      }
      actions={
        <>
          <Button variant="ghost" size="sm" disabled={toggling} onClick={onToggle}>
            {policy.isActive ? 'Desactivar' : 'Activar'}
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Eliminar ${policy.name}`}
            onClick={onDelete}
          >
            <Trash2 />
          </Button>
        </>
      }
    />
  );
}

function PolicyCells({ policy }: { policy: SlaPolicy }) {
  return (
    <>
      <Td className="font-medium">{policy.name}</Td>
      <Td className="font-mono text-[12.5px]">{formatMinutes(policy.firstResponseMinutes)}</Td>
      <Td className="font-mono text-[12.5px]">{formatMinutes(policy.resolutionMinutes)}</Td>
      <Td className="text-ink-2">{policy.businessHours?.name ?? '24/7'}</Td>
    </>
  );
}

function PolicyActions({
  policy,
  onEdit,
  onToggle,
  onDelete,
  toggling,
}: {
  policy: SlaPolicy;
  onEdit: () => void;
  onToggle: () => void;
  onDelete: () => void;
  toggling: boolean;
}) {
  return (
    <>
      <Button variant="ghost" size="sm" disabled={toggling} onClick={onToggle}>
        {policy.isActive ? 'Desactivar' : 'Activar'}
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label={`Editar ${policy.name}`} onClick={onEdit}>
        <Pencil />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Eliminar ${policy.name}`}
        onClick={onDelete}
      >
        <Trash2 />
      </Button>
    </>
  );
}

function HoursCard({
  hours,
  onEdit,
  onDelete,
}: {
  hours: BusinessHours;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const used = hours.policyCount;
  return (
    <section className="rounded-lg bg-surface px-4 py-3 shadow-ring">
      <div className="mb-2 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="flex items-center gap-1.5 text-[14px] font-semibold break-words">
            <Clock aria-hidden className="size-4 text-ink-3" strokeWidth={1.75} />
            {hours.name}
          </h3>
          <p className="text-[12.5px] break-all text-ink-3">
            {hours.timezone} ·{' '}
            {used === 0 ? 'sin uso' : used === 1 ? '1 política' : `${used} políticas`}
          </p>
        </div>
        <div className="flex shrink-0">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Editar ${hours.name}`}
            onClick={onEdit}
          >
            <Pencil />
          </Button>
          {used === 0 ? (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Eliminar ${hours.name}`}
              onClick={onDelete}
            >
              <Trash2 />
            </Button>
          ) : null}
        </div>
      </div>
      <dl className="grid grid-cols-[96px_minmax(0,1fr)] gap-x-3 gap-y-1 text-[13px]">
        {weekDayOrder.map((day) => {
          const slots = hours.slots.filter((s) => s.dayOfWeek === day);
          return (
            <div key={day} className="contents">
              <dt className="text-ink-3">{weekDayLabels[day]}</dt>
              <dd className={cn('font-mono text-[12.5px]', slots.length === 0 && 'text-ink-3')}>
                {slots.length === 0
                  ? 'cerrado'
                  : slots
                      .map((s) => `${formatClock(s.startMinute)}–${formatClock(s.endMinute)}`)
                      .join(', ')}
              </dd>
            </div>
          );
        })}
      </dl>
      <HolidaysLine holidays={hours.holidays} />
    </section>
  );
}

function HolidaysLine({ holidays }: { holidays: BusinessHours['holidays'] }) {
  if (holidays.length === 0) {
    return <p className="mt-2 text-[12.5px] text-ink-3">Sin feriados cargados.</p>;
  }
  const today = new Date().toISOString().slice(0, 10);
  const next = holidays.find((h) => h.date >= today);
  return (
    <p className="mt-2 text-[12.5px] text-ink-3">
      {holidays.length === 1 ? '1 feriado' : `${holidays.length} feriados`}
      {next ? (
        <>
          {' '}
          · próximo:{' '}
          <span className="text-ink-2">
            {new Date(`${next.date}T12:00:00Z`).toLocaleDateString('es-AR', {
              day: 'numeric',
              month: 'short',
              timeZone: 'UTC',
            })}{' '}
            ({next.name})
          </span>
        </>
      ) : null}
    </p>
  );
}
