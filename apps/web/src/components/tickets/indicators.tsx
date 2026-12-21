'use client';

import type { SlaState, Tag, TicketPriority, TicketStatus } from '@helpdesk/shared';
import { Check, Clock, Pause, TriangleAlert, User } from 'lucide-react';
import { type ComponentProps } from 'react';
import { initials } from '@/components/shell/account-menu';
import { priorityLabels, statusLabels } from '@/lib/labels';
import { useNow } from '@/lib/use-now';
import { cn } from '@/lib/utils';

// ─── Status (DESIGN §7.1) ─────────────────────────────────────────────────────

const statusStyles: Record<TicketStatus, { pill: string; dot: string }> = {
  new: { pill: 'bg-info-soft text-info-ink', dot: 'bg-info' },
  open: { pill: 'bg-accent-soft text-accent-text', dot: 'bg-accent' },
  pending: { pill: 'bg-warn-soft text-warn-ink', dot: 'bg-warn' },
  on_hold: { pill: 'bg-hold-soft text-hold', dot: 'bg-hold' },
  resolved: { pill: 'bg-ok-soft text-ok-ink', dot: 'bg-ok' },
  closed: { pill: 'bg-surface-3 text-ink-2', dot: 'bg-ink-3' },
};

export function StatusBadge({ status, className }: { status: TicketStatus; className?: string }) {
  const style = statusStyles[status];
  return (
    <span
      className={cn(
        'inline-flex h-[22px] shrink-0 items-center gap-1.5 rounded-full px-2 text-[12px] font-medium whitespace-nowrap',
        style.pill,
        className,
      )}
    >
      <span aria-hidden className={cn('size-1.5 rounded-full', style.dot)} />
      {statusLabels[status]}
    </span>
  );
}

// ─── Priority (DESIGN §7.2): four bars plus the text ───────────────────────────

const priorityLevel: Record<TicketPriority, number> = { low: 1, medium: 2, high: 3, urgent: 4 };
const barHeights = [4, 7, 10, 12];

export function PriorityIndicator({
  priority,
  className,
}: {
  priority: TicketPriority;
  className?: string;
}) {
  const urgent = priority === 'urgent';
  const level = priorityLevel[priority];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 text-[13px] whitespace-nowrap',
        urgent ? 'font-semibold text-bad-ink' : 'text-ink-2',
        className,
      )}
    >
      <span aria-hidden className="flex h-3 items-end gap-[2px]">
        {barHeights.map((height, i) => (
          <span
            key={height}
            style={{ height }}
            className={cn(
              'w-[3px] rounded-[1px]',
              i < level ? (urgent ? 'bg-bad' : 'bg-ink-2') : 'bg-surface-3',
            )}
          />
        ))}
      </span>
      {priorityLabels[priority]}
    </span>
  );
}

// ─── SLA (DESIGN §7.3) ────────────────────────────────────────────────────────

function remaining(iso: string, now: number): string {
  const minutes = Math.round(Math.abs(new Date(iso).getTime() - now) / 60_000);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours < 48) return rest ? `${hours} h ${rest} min` : `${hours} h`;
  return `${Math.round(hours / 24)} d`;
}

/**
 * Due time of the resolution SLA (DESIGN §7.3). A breach shows even while the clock is stopped:
 * a late ticket waiting for the customer is still late.
 */
export function SlaBadge({
  state,
  dueAt,
  pausedAt,
  className,
}: {
  state: SlaState;
  dueAt: string | null;
  pausedAt?: string | null;
  className?: string;
}) {
  const now = useNow();
  const base =
    'inline-flex h-[22px] items-center gap-1 rounded-full px-2 font-mono text-[11.5px] whitespace-nowrap [&_svg]:size-3 [&_svg]:stroke-[1.75]';
  if (state === 'met') {
    return (
      <span className={cn(base, 'text-ink-3', className)}>
        <Check aria-hidden />
        cumplido
      </span>
    );
  }
  if (!dueAt) {
    return (
      <span className={cn(base, 'px-0 text-ink-3', className)} aria-label="Sin SLA">
        —
      </span>
    );
  }
  if (state === 'breached' || (!pausedAt && new Date(dueAt).getTime() < now)) {
    return (
      <span className={cn(base, 'bg-bad text-white', className)}>
        <TriangleAlert aria-hidden />
        {pausedAt ? 'vencido' : `vencido hace ${remaining(dueAt, now)}`}
      </span>
    );
  }
  if (pausedAt) {
    return (
      <span className={cn(base, 'text-ink-3', className)}>
        <Pause aria-hidden />
        en pausa
      </span>
    );
  }
  return (
    <span
      className={cn(
        base,
        state === 'warning' ? 'bg-warn-soft text-warn-ink' : 'px-0 text-ok-ink',
        className,
      )}
    >
      <Clock aria-hidden />
      {remaining(dueAt, now)}
    </span>
  );
}

// ─── Avatars and tags (DESIGN §7.4) ──────────────────────────────────────────

const avatarSizes = { xs: 'size-5 text-[9px]', sm: 'size-7 text-[11px]', md: 'size-9 text-[13px]' };

function hue(name: string): number {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) % 360;
  return hash;
}

/** Initials over a color derived from the name. Without a name: «sin asignar». */
export function Avatar({
  name,
  size = 'sm',
  className,
}: {
  name: string | null;
  size?: keyof typeof avatarSizes;
  className?: string;
}) {
  if (!name) {
    return (
      <span
        aria-hidden
        className={cn(
          'grid shrink-0 place-items-center rounded-full bg-surface-3 text-ink-3',
          avatarSizes[size],
          className,
        )}
      >
        <User className="size-[60%]" strokeWidth={1.75} />
      </span>
    );
  }
  const h = hue(name);
  return (
    <span
      aria-hidden
      style={{ '--h': h } as React.CSSProperties}
      className={cn(
        'grid shrink-0 place-items-center rounded-full font-semibold',
        'bg-[oklch(.9_.05_var(--h))] text-[oklch(.35_.08_var(--h))]',
        'dark:bg-[oklch(.38_.07_var(--h))] dark:text-[oklch(.92_.04_var(--h))]',
        avatarSizes[size],
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}

export function TagPill({
  tag,
  className,
  children,
  ...props
}: { tag: Tag } & ComponentProps<'span'>) {
  return (
    <span
      className={cn(
        'inline-flex h-[22px] items-center gap-1.5 rounded-full bg-surface-3 px-2 text-[12px] font-medium whitespace-nowrap text-ink-2',
        className,
      )}
      {...props}
    >
      <span aria-hidden className="size-1.5 rounded-full" style={{ backgroundColor: tag.color }} />
      {tag.name}
      {children}
    </span>
  );
}
