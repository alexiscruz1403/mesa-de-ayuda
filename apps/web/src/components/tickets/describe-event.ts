import type { TicketEvent, TicketPriority, TicketStatus } from '@helpdesk/shared';
import {
  ArrowRightLeft,
  ArrowUpRight,
  Archive,
  GitMerge,
  Star,
  CircleCheck,
  Flag,
  FolderInput,
  type LucideIcon,
  PencilLine,
  Plus,
  Sparkles,
  RefreshCw,
  RotateCcw,
  Tag,
  Timer,
  TriangleAlert,
  UserMinus,
  UserPlus,
  Users,
  Zap,
} from 'lucide-react';
import { priorityLabels, slaTargetLabels, statusLabels } from '@/lib/labels';

type Ref = { id: string; name: string } | null;
type Perspective = 'staff' | 'customer';

const refName = (value: unknown) => (value as Ref)?.name ?? null;
const ticketRef = (value: unknown) => {
  const t = value as { number?: number; subject?: string } | null;
  return t?.number ? `#${t.number}${t.subject ? ` «${t.subject}»` : ''}` : 'otro ticket';
};
const stars = (n: unknown) => (typeof n === 'number' ? `${n} de 5` : '');

const strategyText: Record<string, string> = {
  round_robin: 'por turnos',
  least_loaded: 'por menor carga',
};

const targetOf = (value: unknown) =>
  slaTargetLabels[value === 'first_response' ? 'first_response' : 'resolution'];

/** «… por la regla «Facturas a Cobranzas»» when an automation did it. */
const byRule = (data: Record<string, unknown>) =>
  refName(data.rule) ? ` (regla «${refName(data.rule)}»)` : '';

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
  const text = (base: { icon: LucideIcon; text: string }) => ({
    ...base,
    text: base.text + byRule(d),
  });
  switch (event.type) {
    case 'rule_applied':
      return { icon: Zap, text: `Se aplicó la regla «${refName(d.rule) ?? ''}»` };
    case 'auto_assigned': {
      const how = strategyText[String(d.strategy)];
      return text({
        icon: UserPlus,
        text: `El sistema asignó el ticket a ${refName(d.to) ?? 'alguien'}${how ? ` ${how}` : ''}`,
      });
    }
    case 'sla_warning':
      return {
        icon: Timer,
        text: `El SLA de ${targetOf(d.target)} está en riesgo (80 % del tiempo)`,
      };
    case 'sla_breached':
      return { icon: TriangleAlert, text: `Venció el SLA de ${targetOf(d.target)}` };
    case 'sla_met':
      return { icon: CircleCheck, text: `SLA de ${targetOf(d.target)} cumplido` };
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
      return text({
        icon: Flag,
        text: `${actor} cambió la prioridad de ${priorityLabels[d.from as TicketPriority]} a ${priorityLabels[d.to as TicketPriority]}`,
      });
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
      return text({
        icon: Users,
        text: refName(d.to)
          ? `${actor} movió el ticket al equipo ${refName(d.to)}`
          : `${actor} sacó el ticket del equipo ${refName(d.from) ?? ''}`.trim(),
      });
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
      return text({ icon: Tag, text: `${actor} agregó la etiqueta «${refName(d.tag) ?? ''}»` });
    case 'tag_removed':
      return { icon: Tag, text: `${actor} quitó la etiqueta «${refName(d.tag) ?? ''}»` };
    case 'auto_closed':
      return {
        icon: Archive,
        text: `El sistema cerró el ticket tras ${String(d.days)} días resuelto`,
      };
    case 'escalated':
      return {
        icon: ArrowUpRight,
        text: `Se escaló a ${refName(d.to) ?? 'otro agente'} por vencer el SLA de ${targetOf(d.target)}${refName(d.from) ? ` (lo tenía ${refName(d.from)})` : ''}`,
      };
    case 'merged_into':
      return {
        icon: GitMerge,
        text: `${actor} ${verb('unificó', 'unificaste')} este ticket con ${ticketRef(d.to)}`,
      };
    case 'merged_from':
      return {
        icon: GitMerge,
        text: `${actor} ${verb('unificó', 'unificaste')} ${ticketRef(d.from)} en este ticket`,
      };
    case 'csat_rated':
      return {
        icon: Star,
        text: `${actor} ${verb('calificó', 'calificaste')} la atención con ${stars(d.rating)}`,
      };
    case 'ai_classified': {
      const priority = d.priority as { to?: TicketPriority } | undefined;
      const parts = [
        refName(d.category) ? `categoría «${refName(d.category)}»` : null,
        priority?.to ? `prioridad ${priorityLabels[priority.to]}` : null,
      ].filter(Boolean);
      return { icon: Sparkles, text: `La IA clasificó el ticket: ${parts.join(' y ')}` };
    }
    default:
      return { icon: RefreshCw, text: `${actor} actualizó el ticket` };
  }
}
