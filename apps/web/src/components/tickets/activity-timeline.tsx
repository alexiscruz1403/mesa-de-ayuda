import type { TicketEvent, TicketPriority, TicketStatus } from '@helpdesk/shared';
import {
  ArrowRightLeft,
  Flag,
  FolderInput,
  type LucideIcon,
  PencilLine,
  Plus,
  RefreshCw,
  RotateCcw,
  Tag,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import { Fragment } from 'react';
import { formatDay, formatTime, priorityLabels, statusLabels } from '@/lib/labels';

type Ref = { id: string; name: string } | null;
type Perspective = 'staff' | 'customer';

const refName = (value: unknown) => (value as Ref)?.name ?? null;

/** One sentence per event, in the voice of DESIGN §11 («Lucía cambió el estado de Nuevo a Abierto»). */
export function describeEvent(
  event: TicketEvent,
  perspective: Perspective,
): { icon: LucideIcon; text: string } {
  const d = event.data;
  const actor =
    event.actor.type === 'system'
      ? 'El sistema'
      : perspective === 'customer' && event.actor.type === 'customer'
        ? 'Vos'
        : (event.actor.name ?? 'Alguien');
  const third = actor !== 'Vos';
  const verb = (thirdPerson: string, second: string) => (third ? thirdPerson : second);
  switch (event.type) {
    case 'created':
      return { icon: Plus, text: `${actor} ${verb('creó', 'creaste')} el ticket` };
    case 'subject_changed':
      return { icon: PencilLine, text: `${actor} cambió el asunto a «${String(d.to)}»` };
    case 'status_changed':
      return {
        icon: RefreshCw,
        text: `${actor} ${verb('cambió', 'cambiaste')} el estado de ${statusLabels[d.from as TicketStatus]} a ${statusLabels[d.to as TicketStatus]}`,
      };
    case 'reopened':
      return { icon: RotateCcw, text: `${actor} ${verb('reabrió', 'reabriste')} el ticket` };
    case 'priority_changed':
      return {
        icon: Flag,
        text: `${actor} cambió la prioridad de ${priorityLabels[d.from as TicketPriority]} a ${priorityLabels[d.to as TicketPriority]}`,
      };
    case 'category_changed':
      return {
        icon: FolderInput,
        text: refName(d.to)
          ? `${actor} cambió la categoría a «${refName(d.to)}»`
          : `${actor} quitó la categoría`,
      };
    case 'department_changed':
      return {
        icon: FolderInput,
        text: refName(d.to)
          ? `${actor} movió el ticket al departamento ${refName(d.to)}`
          : `${actor} quitó el departamento`,
      };
    case 'team_changed':
      return {
        icon: Users,
        text: refName(d.to)
          ? `${actor} movió el ticket al equipo ${refName(d.to)}`
          : `${actor} sacó el ticket del equipo ${refName(d.from) ?? ''}`.trim(),
      };
    case 'assigned': {
      const to = d.to as Ref;
      if (to && to.id === event.actor.id)
        return { icon: UserPlus, text: `${actor} tomó el ticket` };
      return {
        icon: d.from ? ArrowRightLeft : UserPlus,
        text: `${actor} asignó el ticket a ${to?.name ?? 'alguien'}`,
      };
    }
    case 'unassigned':
      return {
        icon: UserMinus,
        text: `${actor} quitó la asignación${refName(d.from) ? ` a ${refName(d.from)}` : ''}`,
      };
    case 'tag_added':
      return { icon: Tag, text: `${actor} agregó la etiqueta «${refName(d.tag) ?? ''}»` };
    case 'tag_removed':
      return { icon: Tag, text: `${actor} quitó la etiqueta «${refName(d.tag) ?? ''}»` };
    default:
      return { icon: RefreshCw, text: `${actor} actualizó el ticket` };
  }
}

/** Events with day separators and mono times (DESIGN §6.8). Messages join in stage 3. */
export function ActivityTimeline({
  events,
  perspective,
}: {
  events: TicketEvent[];
  perspective: Perspective;
}) {
  return (
    <ol className="flex flex-col" aria-label="Actividad del ticket">
      {events.map((event, index) => {
        const day = formatDay(event.createdAt);
        const previous = events[index - 1];
        const showDay = !previous || formatDay(previous.createdAt) !== day;
        const { icon: Icon, text } = describeEvent(event, perspective);
        const reason = typeof event.data.reason === 'string' ? event.data.reason : null;
        return (
          <Fragment key={event.id}>
            {showDay ? (
              <li
                aria-hidden
                className="my-3 flex items-center gap-3 text-[12px] font-medium text-ink-3 before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line"
              >
                {day}
              </li>
            ) : null}
            <li className="flex items-start gap-2.5 py-1.5 text-[13px] text-ink-2">
              <Icon
                aria-hidden
                className="mt-0.5 size-3.5 shrink-0 text-ink-3"
                strokeWidth={1.75}
              />
              <span className="min-w-0 flex-1">
                {text}
                {reason ? <span className="block text-ink-3">Motivo: {reason}</span> : null}
              </span>
              <time
                dateTime={event.createdAt}
                className="shrink-0 font-mono text-[11.5px] text-ink-3"
              >
                {formatTime(event.createdAt)}
              </time>
            </li>
          </Fragment>
        );
      })}
    </ol>
  );
}
