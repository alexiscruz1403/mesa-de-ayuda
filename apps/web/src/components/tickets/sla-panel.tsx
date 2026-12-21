'use client';

import type { SlaState, TicketDetail } from '@helpdesk/shared';
import { Check, Clock, Pause, TriangleAlert } from 'lucide-react';
import { formatTime } from '@/lib/labels';
import { useNow } from '@/lib/use-now';
import { cn } from '@/lib/utils';

const dayFormat = new Intl.DateTimeFormat('es-AR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

const startOfDay = (time: number) => {
  const d = new Date(time);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/** «hoy a las 14:02», «mañana a las 09:30», «el martes 23 de diciembre a las 10:00». */
export function formatDue(iso: string, now: number): string {
  const due = new Date(iso).getTime();
  const days = Math.round((startOfDay(due) - startOfDay(now)) / 86_400_000);
  const time = `a las ${formatTime(iso)}`;
  if (days === 0) return `hoy ${time}`;
  if (days === 1) return `mañana ${time}`;
  if (days === -1) return `ayer ${time}`;
  return `el ${dayFormat.format(due)} ${time}`;
}

function span(minutes: number): string {
  if (minutes < 1) return 'menos de 1 min';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
  return `${Math.round(hours / 24)} días`;
}

type Look = 'ok' | 'warning' | 'breached' | 'met' | 'paused';

const barColors: Record<Look, string> = {
  ok: 'bg-ok',
  warning: 'bg-warn',
  breached: 'bg-bad',
  met: 'bg-ok',
  paused: 'bg-ink-3',
};

interface TargetProps {
  label: string;
  state: SlaState;
  startAt: string;
  dueAt: string | null;
  doneAt: string | null;
  doneText: string;
  /** When the clock stopped, if it is stopped. */
  pausedAt: string | null;
  now: number;
}

/** One SLA target: what it is, how much time is left and a progress bar (DESIGN §7.3). */
function SlaTarget({ label, state, startAt, dueAt, doneAt, doneText, pausedAt, now }: TargetProps) {
  if (!dueAt) return null;
  const paused = pausedAt !== null;
  const due = new Date(dueAt).getTime();
  const start = new Date(startAt).getTime();
  const late = state === 'breached' || (!paused && state !== 'met' && now > due);
  const look: Look =
    state === 'met'
      ? 'met'
      : late
        ? 'breached'
        : paused
          ? 'paused'
          : state === 'warning'
            ? 'warning'
            : 'ok';
  const until = new Date(doneAt ?? pausedAt ?? now).getTime();
  const progress =
    look === 'met' || look === 'breached'
      ? 100
      : Math.min(100, Math.max(2, ((until - start) / Math.max(1, due - start)) * 100));

  let text: string;
  if (look === 'met') text = doneText;
  else if (look === 'breached') {
    text = doneAt
      ? `Se cumplió tarde: vencía ${formatDue(dueAt, now)}.`
      : `Venció ${formatDue(dueAt, now)} (hace ${span(Math.round((now - due) / 60_000))}).`;
  } else if (look === 'paused')
    text = `En pausa. Vencía ${formatDue(dueAt, now)} al detenerse el reloj.`;
  else
    text = `Vence ${formatDue(dueAt, now)} (en ${span(Math.max(0, Math.round((due - now) / 60_000)))}).`;

  const Icon =
    look === 'met'
      ? Check
      : look === 'breached'
        ? TriangleAlert
        : look === 'paused'
          ? Pause
          : Clock;
  return (
    <div className="py-1.5">
      <div className="mb-1.5 flex items-center justify-between gap-2 text-[13px]">
        <span className="font-medium">{label}</span>
        <span
          className={cn(
            'inline-flex items-center gap-1 font-mono text-[11.5px] [&_svg]:size-3 [&_svg]:stroke-[1.75]',
            look === 'breached' && 'text-bad-ink',
            look === 'warning' && 'text-warn-ink',
            look === 'ok' && 'text-ok-ink',
            (look === 'met' || look === 'paused') && 'text-ink-3',
          )}
        >
          <Icon aria-hidden />
          {
            {
              ok: 'en tiempo',
              warning: 'en riesgo',
              breached: 'vencido',
              met: 'cumplido',
              paused: 'en pausa',
            }[look]
          }
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={`Tiempo consumido de ${label.toLowerCase()}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress)}
        className="h-1.5 overflow-hidden rounded-full bg-surface-3"
      >
        <div
          className={cn(
            'h-full rounded-full transition-[width] duration-300 ease-out',
            barColors[look],
          )}
          style={{ width: `${progress}%` }}
        />
      </div>
      <p className="mt-1.5 text-[12.5px] text-ink-2">{text}</p>
    </div>
  );
}

/** First response and resolution of the ticket's SLA, side panel of the detail. */
export function SlaPanel({ ticket }: { ticket: TicketDetail }) {
  const now = useNow(30_000);
  return (
    <section className="rounded-lg bg-surface px-4 py-3 shadow-ring">
      <h2 className="mb-1 text-[14px] font-semibold">SLA</h2>
      {ticket.resolutionDueAt ? (
        <>
          <SlaTarget
            label="Primera respuesta"
            state={ticket.slaFirstResponseState}
            startAt={ticket.createdAt}
            dueAt={ticket.firstResponseDueAt}
            doneAt={ticket.firstRespondedAt}
            doneText={
              ticket.firstRespondedAt
                ? `Respondido ${formatDue(ticket.firstRespondedAt, now)}.`
                : 'Cumplido.'
            }
            pausedAt={ticket.firstRespondedAt ? null : ticket.slaPausedAt}
            now={now}
          />
          <SlaTarget
            label="Resolución"
            state={ticket.slaResolutionState}
            startAt={ticket.createdAt}
            dueAt={ticket.resolutionDueAt}
            doneAt={ticket.resolvedAt}
            doneText={
              ticket.resolvedAt ? `Resuelto ${formatDue(ticket.resolvedAt, now)}.` : 'Cumplido.'
            }
            pausedAt={ticket.slaPausedAt}
            now={now}
          />
          <p className="mt-1 text-[12px] text-ink-3">
            El reloj se pausa en «Pendiente» y «En espera».
          </p>
        </>
      ) : (
        <p className="text-[12.5px] text-ink-3">
          Esta prioridad no tiene una política de SLA, así que el ticket no tiene vencimiento.
        </p>
      )}
    </section>
  );
}
