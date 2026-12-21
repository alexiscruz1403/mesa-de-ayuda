import type {
  BusinessHours,
  CreateSlaPolicyInput,
  SaveBusinessHoursInput,
  SlaPolicy,
  TicketPriority,
  TicketStatus,
  UpdateSlaPolicyInput,
} from '@helpdesk/shared';
import type { Db } from '../../db/prisma';
import type { Prisma } from '../../generated/prisma/client';
import { isUniqueViolation } from '../../lib/db-errors';
import { BadRequestError, ConflictError, NotFoundError } from '../../lib/errors';
import type { EventInput } from '../activity/activity.repository';
import {
  type PolicyLike,
  type SlaPatch,
  type SlaTicket,
  onCreate,
  onFirstResponse,
  onPolicyChange,
  onStatusChange,
} from './sla.calc';

/** Columns the SLA rules read from a ticket. Spread into the selects that feed them. */
export const slaTicketSelect = {
  createdAt: true,
  status: true,
  priority: true,
  slaPolicyId: true,
  firstResponseDueAt: true,
  firstResponseWarnAt: true,
  resolutionDueAt: true,
  resolutionWarnAt: true,
  firstRespondedAt: true,
  slaPausedAt: true,
  slaPausedMinutes: true,
  slaFirstResponseState: true,
  slaResolutionState: true,
} satisfies Prisma.TicketSelect;

const policyInclude = {
  businessHours: { include: { slots: true, holidays: { select: { date: true } } } },
} satisfies Prisma.SlaPolicyInclude;
type PolicyRow = Prisma.SlaPolicyGetPayload<{ include: typeof policyInclude }>;

const hoursInclude = {
  slots: { orderBy: [{ dayOfWeek: 'asc' }, { startMinute: 'asc' }] },
  holidays: { orderBy: { date: 'asc' } },
  _count: { select: { policies: true } },
} satisfies Prisma.BusinessHoursInclude;
type HoursRow = Prisma.BusinessHoursGetPayload<{ include: typeof hoursInclude }>;

type Client = Db | Prisma.TransactionClient;

/** `date` columns come back as UTC midnight. */
const toIsoDate = (date: Date) => date.toISOString().slice(0, 10);
const holidayRows = (holidays: SaveBusinessHoursInput['holidays']) =>
  holidays.map((h) => ({ date: new Date(`${h.date}T00:00:00Z`), name: h.name }));

function toPolicyLike(row: PolicyRow): PolicyLike {
  return {
    id: row.id,
    firstResponseMinutes: row.firstResponseMinutes,
    resolutionMinutes: row.resolutionMinutes,
    calendar: row.businessHours
      ? {
          timezone: row.businessHours.timezone,
          slots: row.businessHours.slots,
          holidays: new Set(row.businessHours.holidays.map((h) => toIsoDate(h.date))),
        }
      : null,
  };
}

function toPolicyDto(row: PolicyRow): SlaPolicy {
  return {
    id: row.id,
    name: row.name,
    priority: row.priority,
    firstResponseMinutes: row.firstResponseMinutes,
    resolutionMinutes: row.resolutionMinutes,
    businessHours: row.businessHours
      ? { id: row.businessHours.id, name: row.businessHours.name }
      : null,
    isActive: row.isActive,
  };
}

function toHoursDto(row: HoursRow): BusinessHours {
  return {
    id: row.id,
    name: row.name,
    timezone: row.timezone,
    slots: row.slots.map(({ dayOfWeek, startMinute, endMinute }) => ({
      dayOfWeek,
      startMinute,
      endMinute,
    })),
    holidays: row.holidays.map((h) => ({ date: toIsoDate(h.date), name: h.name })),
    policyCount: row._count.policies,
  };
}

const policyNotFound = () =>
  new NotFoundError('SLA_POLICY_NOT_FOUND', 'No encontramos esa política de SLA');
const hoursNotFound = () =>
  new NotFoundError('BUSINESS_HOURS_NOT_FOUND', 'No encontramos ese horario laboral');
const priorityTaken = () =>
  new ConflictError(
    'SLA_POLICY_PRIORITY_TAKEN',
    'Ya hay una política activa para esa prioridad. Desactivala o editala.',
  );

/** Events for the targets that this patch marks as met (the timeline shows «SLA cumplido»). */
function metEvents(ticket: SlaTicket, patch: SlaPatch): EventInput[] {
  const events: EventInput[] = [];
  if (patch.slaFirstResponseState === 'met' && ticket.slaFirstResponseState !== 'met') {
    events.push({ type: 'sla_met', data: { target: 'first_response' } });
  }
  if (patch.slaResolutionState === 'met' && ticket.slaResolutionState !== 'met') {
    events.push({ type: 'sla_met', data: { target: 'resolution' } });
  }
  return events;
}

/**
 * SLA policies and working calendars (RF-32 to RF-35). Tickets ask it for the columns to write in
 * their own transaction; the job (sla.job.ts) raises the states and alerts.
 */
export class SlaService {
  constructor(private readonly db: Db) {}

  // ─── Ticket hooks ───────────────────────────────────────────────────────────

  /** The active policy of a priority, with its calendar. */
  async policyFor(priority: TicketPriority, client: Client = this.db): Promise<PolicyLike | null> {
    const row = await client.slaPolicy.findFirst({
      where: { priority, isActive: true },
      include: policyInclude,
    });
    return row ? toPolicyLike(row) : null;
  }

  private async policyById(id: string | null, client: Client): Promise<PolicyLike | null> {
    if (!id) return null;
    const row = await client.slaPolicy.findUnique({ where: { id }, include: policyInclude });
    return row ? toPolicyLike(row) : null;
  }

  async forCreate(priority: TicketPriority, createdAt: Date, client?: Client): Promise<SlaPatch> {
    return onCreate(createdAt, await this.policyFor(priority, client));
  }

  async forStatus(
    ticket: SlaTicket,
    to: TicketStatus,
    now: Date,
    client: Client = this.db,
  ): Promise<{ patch: SlaPatch; events: EventInput[] }> {
    const patch = onStatusChange(
      ticket,
      to,
      now,
      await this.policyById(ticket.slaPolicyId, client),
    );
    return { patch, events: metEvents(ticket, patch) };
  }

  async forPriority(
    ticket: SlaTicket,
    priority: TicketPriority,
    now: Date,
    client?: Client,
  ): Promise<SlaPatch> {
    return onPolicyChange(ticket, await this.policyFor(priority, client), now);
  }

  forFirstResponse(ticket: SlaTicket, now: Date): { patch: SlaPatch; events: EventInput[] } {
    const patch = onFirstResponse(ticket, now);
    return { patch, events: metEvents(ticket, patch) };
  }

  // ─── Policies ───────────────────────────────────────────────────────────────

  async listPolicies(): Promise<SlaPolicy[]> {
    const rows = await this.db.slaPolicy.findMany({
      include: policyInclude,
      orderBy: [{ priority: 'desc' }, { isActive: 'desc' }, { name: 'asc' }],
    });
    return rows.map(toPolicyDto);
  }

  async createPolicy(input: CreateSlaPolicyInput): Promise<SlaPolicy> {
    await this.assertHours(input.businessHoursId);
    try {
      const row = await this.db.slaPolicy.create({
        data: {
          name: input.name,
          priority: input.priority,
          firstResponseMinutes: input.firstResponseMinutes,
          resolutionMinutes: input.resolutionMinutes,
          businessHoursId: input.businessHoursId ?? null,
          isActive: input.isActive,
        },
        include: policyInclude,
      });
      return toPolicyDto(row);
    } catch (error) {
      if (isUniqueViolation(error)) throw priorityTaken();
      throw error;
    }
  }

  /**
   * Changes apply to the tickets created from now on; open tickets keep their due dates (they were
   * promised with the old policy).
   */
  async updatePolicy(id: string, input: UpdateSlaPolicyInput): Promise<SlaPolicy> {
    const current = await this.db.slaPolicy.findUnique({ where: { id } });
    if (!current) throw policyNotFound();
    await this.assertHours(input.businessHoursId);
    const first = input.firstResponseMinutes ?? current.firstResponseMinutes;
    const resolution = input.resolutionMinutes ?? current.resolutionMinutes;
    if (first > resolution) {
      throw new BadRequestError('La primera respuesta no puede tardar más que la resolución', [
        {
          path: 'firstResponseMinutes',
          message: 'La primera respuesta no puede tardar más que la resolución',
        },
      ]);
    }
    try {
      const row = await this.db.slaPolicy.update({
        where: { id },
        data: input,
        include: policyInclude,
      });
      return toPolicyDto(row);
    } catch (error) {
      if (isUniqueViolation(error)) throw priorityTaken();
      throw error;
    }
  }

  /** Tickets that used it keep their due dates and lose the link. */
  async deletePolicy(id: string): Promise<void> {
    const { count } = await this.db.slaPolicy.deleteMany({ where: { id } });
    if (count === 0) throw policyNotFound();
  }

  // ─── Business hours ─────────────────────────────────────────────────────────

  async listBusinessHours(): Promise<BusinessHours[]> {
    const rows = await this.db.businessHours.findMany({
      include: hoursInclude,
      orderBy: { name: 'asc' },
    });
    return rows.map(toHoursDto);
  }

  async createBusinessHours(input: SaveBusinessHoursInput): Promise<BusinessHours> {
    const row = await this.db.businessHours.create({
      data: {
        name: input.name,
        timezone: input.timezone,
        slots: { createMany: { data: input.slots } },
        holidays: { createMany: { data: holidayRows(input.holidays) } },
      },
      include: hoursInclude,
    });
    return toHoursDto(row);
  }

  /** Replaces the name, the zone and every slot (SPEC §6: PUT). */
  async replaceBusinessHours(id: string, input: SaveBusinessHoursInput): Promise<BusinessHours> {
    const row = await this.db.$transaction(async (tx) => {
      const existing = await tx.businessHours.findUnique({ where: { id } });
      if (!existing) throw hoursNotFound();
      await tx.businessHourSlot.deleteMany({ where: { businessHoursId: id } });
      await tx.holiday.deleteMany({ where: { businessHoursId: id } });
      return tx.businessHours.update({
        where: { id },
        data: {
          name: input.name,
          timezone: input.timezone,
          slots: { createMany: { data: input.slots } },
          holidays: { createMany: { data: holidayRows(input.holidays) } },
        },
        include: hoursInclude,
      });
    });
    return toHoursDto(row);
  }

  async deleteBusinessHours(id: string): Promise<void> {
    const row = await this.db.businessHours.findUnique({ where: { id }, include: hoursInclude });
    if (!row) throw hoursNotFound();
    if (row._count.policies > 0) {
      throw new ConflictError(
        'BUSINESS_HOURS_IN_USE',
        'Hay políticas de SLA que usan este horario. Cambiales el horario primero.',
      );
    }
    await this.db.businessHours.delete({ where: { id } });
  }

  private async assertHours(id: string | null | undefined): Promise<void> {
    if (!id) return;
    if (!(await this.db.businessHours.findUnique({ where: { id }, select: { id: true } }))) {
      throw new BadRequestError('Elegí un horario de la lista', [
        { path: 'businessHoursId', message: 'Elegí un horario de la lista' },
      ]);
    }
  }
}
