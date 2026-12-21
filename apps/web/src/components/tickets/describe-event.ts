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
import { priorityLabels, statusLabels } from '@/lib/labels';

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
