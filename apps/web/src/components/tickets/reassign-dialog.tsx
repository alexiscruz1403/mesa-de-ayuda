'use client';

import type { Team, TicketDetail } from '@helpdesk/shared';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Select, Textarea } from '@/components/ui/field';
import { ticketApi, useTicketMutation } from './use-ticket';

/** RF-30: team and agent, with a reason that stays in the history (DESIGN §6.6). */
export function ReassignDialog({
  ticket,
  teams,
  open,
  onOpenChange,
}: {
  ticket: TicketDetail;
  teams: Team[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  // The parent remounts the dialog on every opening (key), so the fields start from the ticket.
  const [teamId, setTeamId] = useState(ticket.team?.id ?? '');
  const [assigneeId, setAssigneeId] = useState(ticket.assignee?.id ?? '');
  const [reason, setReason] = useState('');

  const team = teams.find((t) => t.id === teamId);
  const members = (team?.members ?? []).filter((m) => m.isActive);

  const assign = useTicketMutation(
    ticket.number,
    () =>
      ticketApi.assign(ticket.number, {
        teamId: teamId || null,
        assigneeId: assigneeId || null,
        reason: reason.trim() || undefined,
      }),
    (updated) => {
      onOpenChange(false);
      return updated.assignee
        ? `Ticket #${updated.number} asignado a ${updated.assignee.fullName}`
        : `Ticket #${updated.number} quedó en la cola de ${updated.team?.name ?? 'triage'}`;
    },
  );

  const unchanged =
    teamId === (ticket.team?.id ?? '') && assigneeId === (ticket.assignee?.id ?? '');

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Reasignar #${ticket.number}`}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button
            type="submit"
            form="reassign-form"
            disabled={unchanged}
            loading={assign.isPending}
          >
            {assign.isPending ? 'Reasignando…' : 'Reasignar'}
          </Button>
        </>
      }
    >
      <form
        id="reassign-form"
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          assign.mutate(undefined);
        }}
      >
        <Field label="Equipo">
          {(props) => (
            <Select
              {...props}
              value={teamId}
              onChange={(e) => {
                setTeamId(e.target.value);
                const next = teams.find((t) => t.id === e.target.value);
                if (!next?.members.some((m) => m.userId === assigneeId)) setAssigneeId('');
              }}
            >
              <option value="">Sin equipo (triage)</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} · {t.departmentName}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field
          label="Agente"
          hint={
            teamId
              ? 'Solo aparecen los miembros del equipo.'
              : 'Elegí un equipo para ver sus agentes.'
          }
        >
          {(props) => (
            <Select
              {...props}
              value={assigneeId}
              disabled={!teamId}
              onChange={(e) => setAssigneeId(e.target.value)}
            >
              <option value="">Sin asignar (queda en la cola)</option>
              {members.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.fullName}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Motivo" optional hint="Queda en el historial y lo ve el nuevo asignado.">
          {(props) => (
            <Textarea
              {...props}
              rows={2}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="min-h-[64px]"
            />
          )}
        </Field>
      </form>
    </Dialog>
  );
}
