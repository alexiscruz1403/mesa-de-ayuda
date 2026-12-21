import {
  type AssignmentRule,
  type CreateAssignmentRuleInput,
  type RuleAction,
  type TestRulesInput,
  type TestRulesResult,
  type UpdateAssignmentRuleInput,
  activeTicketStatuses,
  ruleActionSchema,
  ruleConditionSchema,
} from '@helpdesk/shared';
import { z } from 'zod';
import type { Db } from '../../db/prisma';
import type { Prisma } from '../../generated/prisma/client';
import { BadRequestError, NotFoundError } from '../../lib/errors';
import type { EventBus } from '../../lib/event-bus';
import { type EventInput, activity } from '../activity/activity.repository';
import { getGeneralSettings } from '../settings/settings.repository';
import { SlaService } from '../sla/sla.service';
import { toTicketRef } from '../tickets/ticket-access';
import { Assigner } from './assigner';
import { type EngineRule, type TicketFacts, evaluate } from './rules-engine';

type RuleRow = Prisma.AssignmentRuleGetPayload<object>;

const storedConditions = z.array(ruleConditionSchema);
const storedActions = z.array(ruleActionSchema);

function toRuleDto(row: RuleRow): AssignmentRule {
  return {
    id: row.id,
    name: row.name,
    position: row.position,
    isActive: row.isActive,
    matchMode: row.matchMode === 'any' ? 'any' : 'all',
    // Stored JSON is validated on write; a broken row just matches nothing.
    conditions: storedConditions.safeParse(row.conditions).data ?? [],
    actions: storedActions.safeParse(row.actions).data ?? [],
    stopProcessing: row.stopProcessing,
  };
}

const ruleNotFound = () =>
  new NotFoundError('RULE_NOT_FOUND', 'No encontramos esa regla de asignación');
const invalidField = (path: string, message: string) =>
  new BadRequestError(message, [{ path, message }]);

/** How many unassigned tickets one pass of the queue looks at. */
const QUEUE_BATCH = 100;

/**
 * Assignment automation (RF-38 to RF-41, SPEC §5.6): rules on new tickets, the team strategies
 * and the queue of tickets that wait for an agent.
 */
export class AutomationService {
  private readonly assigner: Assigner;
  private readonly sla: SlaService;

  constructor(
    private readonly db: Db,
    private readonly bus: EventBus,
  ) {
    this.assigner = new Assigner(db);
    this.sla = new SlaService(db);
  }

  /**
   * Retries the queue when an agent comes online or finishes a ticket (RF-41), and escalates
   * urgent tickets that breach their SLA (RF-42).
   */
  register(): void {
    this.bus.on('ticket.sla', async ({ ticket, kind, target, priority }) => {
      if (kind !== 'breached' || priority !== 'urgent') return;
      await this.escalate(ticket.id, target);
    });
    this.bus.on('presence.changed', async ({ userId, presence }) => {
      if (presence === 'online') await this.drainQueue(await this.teamsOf(userId));
    });
    this.bus.on('ticket.updated', async ({ previous, statusChange }) => {
      const freed = statusChange && ['resolved', 'closed'].includes(statusChange.to);
      if (freed && previous.assigneeId) {
        await this.drainQueue(await this.teamsOf(previous.assigneeId));
      }
    });
  }

  /** Moves an urgent breached ticket to another agent, when the setting allows it. */
  async escalate(ticketId: string, target: 'first_response' | 'resolution'): Promise<boolean> {
    if (!(await getGeneralSettings(this.db)).autoEscalateUrgent) return false;
    const outcome = await this.assigner.escalate(ticketId, target);
    if (!outcome.escalated) return false;
    const row = await this.db.ticket.findUniqueOrThrow({
      where: { id: ticketId },
      select: {
        id: true,
        number: true,
        subject: true,
        customerId: true,
        teamId: true,
        assigneeId: true,
      },
    });
    const ticket = toTicketRef(row);
    await this.bus.emit('ticket.escalated', { ticket, from: outcome.from, to: outcome.to });
    await this.bus.emit('ticket.updated', {
      ticket,
      actor: null,
      previous: { teamId: ticket.teamId, assigneeId: outcome.from?.id ?? null },
    });
    return true;
  }

  // ─── New tickets ────────────────────────────────────────────────────────────

  /**
   * Runs the rules on a ticket that was just created and then the team's strategy. Rules never
   * replace a team or an agent that staff chose. The caller emits `ticket.created` afterwards, so
   * nothing is emitted here.
   */
  async onTicketCreated(ticketId: string): Promise<void> {
    const ticket = await this.db.ticket.findUnique({
      where: { id: ticketId },
      include: { customer: { select: { companyId: true } } },
    });
    if (!ticket) return;
    const rules = await this.activeRules();
    const result = evaluate(
      {
        subject: ticket.subject,
        priority: ticket.priority,
        channel: ticket.channel,
        categoryId: ticket.categoryId,
        departmentId: ticket.departmentId,
        companyId: ticket.customer.companyId,
      },
      rules,
    );

    if (result.matched.length) {
      const now = new Date();
      const data: Prisma.TicketUncheckedUpdateInput = {};
      const events: EventInput[] = result.matched.map((rule) => ({
        type: 'rule_applied',
        data: { rule },
      }));
      let teamId = ticket.teamId;

      if (!ticket.teamId && result.teamId) {
        const team = await this.db.team.findUnique({
          where: { id: result.teamId },
          select: { id: true, name: true, departmentId: true },
        });
        if (team) {
          teamId = team.id;
          data.teamId = team.id;
          data.departmentId = team.departmentId;
          events.push({
            type: 'team_changed',
            data: {
              from: null,
              to: { id: team.id, name: team.name },
              reason: null,
              rule: result.source.team,
            },
          });
        }
      }
      if (!ticket.assigneeId && result.assigneeId) {
        const user = await this.db.user.findFirst({
          where: {
            id: result.assigneeId,
            isActive: true,
            deletedAt: null,
            ...(teamId && { teamMemberships: { some: { teamId } } }),
          },
          select: { id: true, fullName: true },
        });
        if (user) {
          data.assigneeId = user.id;
          events.push({
            type: 'auto_assigned',
            data: {
              to: { id: user.id, name: user.fullName },
              strategy: 'rule',
              rule: result.source.assignee,
            },
          });
          if (ticket.status === 'new') {
            data.status = 'open';
            events.push({
              type: 'status_changed',
              data: { from: 'new', to: 'open', reason: null },
            });
          }
        }
      }
      if (result.priority && result.priority !== ticket.priority) {
        data.priority = result.priority;
        events.push({
          type: 'priority_changed',
          data: { from: ticket.priority, to: result.priority, rule: result.source.priority },
        });
        Object.assign(data, await this.sla.forPriority(ticket, result.priority, now));
      }
      const existingTags = await this.db.ticketTag.findMany({
        where: { ticketId },
        select: { tagId: true },
      });
      const newTagIds = result.tagIds.filter((id) => !existingTags.some((t) => t.tagId === id));
      const tags = newTagIds.length
        ? await this.db.tag.findMany({ where: { id: { in: newTagIds } } })
        : [];
      if (tags.length) {
        data.tags = { createMany: { data: tags.map((tag) => ({ tagId: tag.id })) } };
        for (const tag of tags) {
          events.push({
            type: 'tag_added',
            data: {
              tag: { id: tag.id, name: tag.name, color: tag.color },
              rule: result.source.tags[tag.id] ?? null,
            },
          });
        }
      }

      await this.db.$transaction(async (tx) => {
        await tx.ticket.update({ where: { id: ticketId }, data: { ...data, updatedAt: now } });
        await activity.record(tx, ticketId, null, events);
      });
    }

    // The team's strategy picks the agent; credit the rule that sent it to that team, if any.
    await this.assigner.assign(ticketId, ticket.teamId ? null : result.source.team);
  }

  // ─── Queue ──────────────────────────────────────────────────────────────────

  /**
   * Assigns waiting tickets, most urgent and oldest first (SPEC §5.6). A team without available
   * agents is skipped for the rest of the pass. Returns how many tickets were assigned.
   */
  async drainQueue(teamIds?: string[]): Promise<number> {
    if (teamIds && teamIds.length === 0) return 0;
    const waiting = await this.db.ticket.findMany({
      where: {
        assigneeId: null,
        teamId: teamIds ? { in: teamIds } : { not: null },
        status: { in: [...activeTicketStatuses] },
        team: { assignStrategy: { not: 'manual' } },
      },
      select: { id: true, teamId: true },
      orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }],
      take: QUEUE_BATCH,
    });
    const full = new Set<string>();
    let assigned = 0;
    for (const { id, teamId } of waiting) {
      if (!teamId || full.has(teamId)) continue;
      const outcome = await this.assigner.assign(id);
      if (!outcome.assigned) {
        if (outcome.reason !== 'not_eligible') full.add(teamId);
        continue;
      }
      assigned++;
      const row = await this.db.ticket.findUniqueOrThrow({ where: { id } });
      await this.bus.emit('ticket.updated', {
        ticket: toTicketRef(row),
        actor: null,
        previous: { teamId: row.teamId, assigneeId: null },
      });
    }
    return assigned;
  }

  private async teamsOf(userId: string): Promise<string[]> {
    const rows = await this.db.teamMember.findMany({ where: { userId }, select: { teamId: true } });
    return rows.map((row) => row.teamId);
  }

  // ─── Rules CRUD ─────────────────────────────────────────────────────────────

  private async activeRules(): Promise<EngineRule[]> {
    const rows = await this.db.assignmentRule.findMany({
      where: { isActive: true },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.map(toRuleDto);
  }

  async list(): Promise<AssignmentRule[]> {
    const rows = await this.db.assignmentRule.findMany({
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.map(toRuleDto);
  }

  /** New rules go last. */
  async create(input: CreateAssignmentRuleInput): Promise<AssignmentRule> {
    await this.assertActions(input.actions);
    const last = await this.db.assignmentRule.aggregate({ _max: { position: true } });
    const row = await this.db.assignmentRule.create({
      data: {
        name: input.name,
        isActive: input.isActive,
        matchMode: input.matchMode,
        conditions: input.conditions as Prisma.InputJsonValue,
        actions: input.actions as Prisma.InputJsonValue,
        stopProcessing: input.stopProcessing,
        position: (last._max.position ?? 0) + 1,
      },
    });
    return toRuleDto(row);
  }

  async update(id: string, input: UpdateAssignmentRuleInput): Promise<AssignmentRule> {
    if (!(await this.db.assignmentRule.findUnique({ where: { id } }))) throw ruleNotFound();
    if (input.actions) await this.assertActions(input.actions);
    const row = await this.db.assignmentRule.update({
      where: { id },
      data: {
        ...input,
        conditions: input.conditions as Prisma.InputJsonValue | undefined,
        actions: input.actions as Prisma.InputJsonValue | undefined,
      },
    });
    return toRuleDto(row);
  }

  async remove(id: string): Promise<void> {
    const { count } = await this.db.assignmentRule.deleteMany({ where: { id } });
    if (count === 0) throw ruleNotFound();
  }

  /** `ids` must list every rule exactly once, in the new order. */
  async reorder(ids: string[]): Promise<AssignmentRule[]> {
    const existing = await this.db.assignmentRule.findMany({ select: { id: true } });
    const same =
      ids.length === existing.length &&
      new Set(ids).size === ids.length &&
      existing.every((rule) => ids.includes(rule.id));
    if (!same) {
      throw invalidField(
        'ids',
        'La lista cambió mientras la ordenabas. Recargá e intentá de nuevo.',
      );
    }
    await this.db.$transaction(
      ids.map((id, index) =>
        this.db.assignmentRule.update({ where: { id }, data: { position: index + 1 } }),
      ),
    );
    return this.list();
  }

  /** What the active rules would do with a ticket like this one, without writing (SPEC §6). */
  async test(input: TestRulesInput): Promise<TestRulesResult> {
    const facts: TicketFacts = {
      subject: input.subject,
      priority: input.priority,
      channel: input.channel,
      categoryId: input.categoryId ?? null,
      departmentId: input.departmentId ?? null,
      companyId: input.companyId ?? null,
    };
    const result = evaluate(facts, await this.activeRules());
    const team = result.teamId
      ? await this.db.team.findUnique({
          where: { id: result.teamId },
          select: { id: true, name: true },
        })
      : null;
    const tags = result.tagIds.length
      ? await this.db.tag.findMany({
          where: { id: { in: result.tagIds } },
          select: { id: true, name: true },
        })
      : [];
    const base = {
      matched: result.matched,
      priority: result.priority ?? input.priority,
      team,
      tags,
    };

    if (result.assigneeId) {
      const user = await this.db.user.findUnique({
        where: { id: result.assigneeId },
        select: { id: true, fullName: true },
      });
      if (user) {
        return {
          ...base,
          assignee: { id: user.id, name: user.fullName },
          strategy: 'rule',
          reason: null,
        };
      }
    }
    if (!team) return { ...base, assignee: null, strategy: null, reason: 'no_team' };
    const outcome = await this.assigner.preview(team.id);
    if (outcome.assigned) {
      return { ...base, assignee: outcome.assignee, strategy: outcome.strategy, reason: null };
    }
    return {
      ...base,
      assignee: null,
      strategy: outcome.reason === 'manual' ? 'manual' : null,
      reason: outcome.reason === 'manual' ? 'manual' : 'no_candidates',
    };
  }

  /** Teams, agents and tags named by the actions must exist. */
  private async assertActions(actions: RuleAction[]): Promise<void> {
    for (const [index, action] of actions.entries()) {
      const path = `actions.${index}.value`;
      if (action.type === 'set_team') {
        if (!(await this.db.team.findUnique({ where: { id: action.value } }))) {
          throw invalidField(path, 'Elegí un equipo de la lista');
        }
      } else if (action.type === 'set_assignee') {
        const user = await this.db.user.findFirst({
          where: { id: action.value, isActive: true, deletedAt: null },
        });
        if (!user) throw invalidField(path, 'El agente no existe o está desactivado');
      } else if (action.type === 'add_tag') {
        if (!(await this.db.tag.findUnique({ where: { id: action.value } }))) {
          throw invalidField(path, 'Esa etiqueta ya no existe');
        }
      }
    }
  }
}
