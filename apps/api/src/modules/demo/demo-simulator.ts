import { activeTicketStatuses } from '@helpdesk/shared';
import type { Logger } from 'pino';
import type { Db } from '../../db/prisma';
import type { Prisma } from '../../generated/prisma/client';
import type { Actor } from '../../lib/actor';
import type { LiveSockets } from '../../realtime/socket';
import type { MessagesService } from '../messages/messages.service';
import type { TicketsService } from '../tickets/tickets.service';
import { HOUR, MINUTE } from './clock';
import type { DemoPresence } from './demo-presence';
import { type Random, rollPick } from './random';
import {
  type Line,
  type Story,
  followUps,
  linesForVisitor,
  nextLine,
  scenarioOf,
  storyOf,
} from './scenarios';
import { CATEGORY, type CategoryKey, TAG } from './seed/catalog.data';
import { CUSTOMERS, type SeedCustomer } from './seed/companies.data';
import { SCENARIO_GAP, freshTicketId, pickCustomer } from './seed/history';
import { DEMO_SUPERVISOR, STAFF, type SeedStaff, TEAMS } from './seed/organization.data';
import {
  arrivalsPerHour,
  breachNote,
  breachNotes,
  channelOf,
  isByStaff,
  lineDueAt,
  ratingOf,
  reassignReasons,
  reassignment,
  routeDelay,
  triageDelay,
} from './timing';

/** With this much open work nobody else writes, so a busy day does not snowball. */
const MAX_ACTIVE = 90;
/** Resolved tickets still move for a while: the customer comes back or rates them. */
const RESOLVED_WINDOW = 12 * HOUR;
/** A ticket that failed (somebody changed the teams, for example) waits before the next try. */
const RETRY = 10 * MINUTE;

const include = {
  messages: {
    select: {
      id: true,
      body: true,
      isInternal: true,
      authorType: true,
      authorUserId: true,
      createdAt: true,
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  },
  events: {
    where: {
      type: { in: ['assigned', 'auto_assigned', 'escalated', 'priority_changed', 'sla_breached'] },
    },
    select: { type: true, data: true, createdAt: true, actorType: true },
    orderBy: { createdAt: 'asc' },
  },
  tags: { select: { tagId: true } },
  csat: { select: { id: true } },
  customer: { select: { fullName: true } },
} satisfies Prisma.TicketInclude;
type TicketRow = Prisma.TicketGetPayload<{ include: typeof include }>;

interface Action {
  at: number;
  actorId: string;
  run: () => Promise<unknown>;
}

const staffById = new Map(
  STAFF.filter((person) => person.role !== 'admin').map((person) => [person.id, person]),
);
const customerById = new Map(CUSTOMERS.map((person) => [person.id, person]));
const categoryKeyOf = (id: string | null) =>
  (Object.keys(CATEGORY) as CategoryKey[]).find((key) => CATEGORY[key].id === id);

const staffActor = (person: SeedStaff): Actor => ({
  id: person.id,
  kind: 'staff',
  role: person.role,
});
const customerActor = (person: SeedCustomer): Actor => ({
  id: person.id,
  kind: 'customer',
  role: 'customer',
});

export interface DemoSimulatorDeps {
  db: Db;
  /** Without the AI: its quota is for the visitors. */
  tickets: TicketsService;
  messages: MessagesService;
  presence: DemoPresence;
  live: Pick<LiveSockets, 'isWatched' | 'typing'>;
  logger: Logger;
  random?: Random;
  /** How long somebody is seen typing (tests skip it). */
  typingMs?: number;
}

/**
 * The other people of the demo. It keeps nothing in memory: every cycle looks at the tickets, works
 * out what should have happened by now and does it through the same services as the app, with their
 * permissions, history, SLA, notifications and sockets.
 *
 * It only acts for the accounts of the seed that nobody is using.
 */
export class DemoSimulator {
  private readonly random: Random;
  private readonly failed = new Map<string, number>();

  constructor(private readonly deps: DemoSimulatorDeps) {
    this.random = deps.random ?? Math.random;
  }

  /** `elapsed`: time since the previous cycle, for the odds of a new ticket. */
  async tick(now = new Date(), elapsed = 15_000): Promise<number> {
    const { db, presence } = this.deps;
    const inUse = await presence.inUse(now);
    await presence.keepOnline(inUse, now);

    const rows = await db.ticket.findMany({
      where: {
        mergedIntoId: null,
        OR: [
          { status: { in: [...activeTicketStatuses] } },
          {
            status: 'resolved',
            csat: null,
            resolvedAt: { gt: new Date(now.getTime() - RESOLVED_WINDOW) },
          },
        ],
      },
      include,
    });
    /** One thing per person and cycle: what piled up during a session comes out little by little. */
    const done = new Set(inUse);
    const due = rows
      .filter((ticket) => (this.failed.get(ticket.id) ?? 0) <= now.getTime())
      .flatMap((ticket) => {
        const next = this.actionsOf(ticket)
          .filter((action) => action.at <= now.getTime() && !inUse.has(action.actorId))
          .sort((a, b) => a.at - b.at)[0];
        return next ? [{ ...next, ticket }] : [];
      })
      .sort((a, b) => a.at - b.at);

    let count = 0;
    for (const action of due) {
      if (done.has(action.actorId)) continue;
      done.add(action.actorId);
      try {
        await action.run();
        this.failed.delete(action.ticket.id);
        count++;
      } catch (error) {
        this.failed.set(action.ticket.id, now.getTime() + RETRY);
        this.deps.logger.warn(
          { err: error, ticket: Number(action.ticket.number) },
          'Demo action failed',
        );
      }
    }

    const active = rows.filter((ticket) => ticket.status !== 'resolved').length;
    const odds = (arrivalsPerHour(now.getTime()) * elapsed) / HOUR;
    if (active < MAX_ACTIVE && this.random() < odds && (await this.openTicket(done))) count++;
    return count;
  }

  // ─── New tickets ────────────────────────────────────────────────────────────

  /** Somebody writes, or calls and an agent writes for them. */
  async openTicket(notNow: ReadonlySet<string> = new Set()): Promise<boolean> {
    const { db, tickets } = this.deps;
    let customer = pickCustomer(this.random);
    for (let i = 0; i < 10 && notNow.has(customer.id); i++) customer = pickCustomer(this.random);
    if (notNow.has(customer.id)) return false;

    const latest = await db.ticket.findMany({
      where: { customerId: { in: [...customerById.keys()] } },
      select: { id: true, customerId: true },
      orderBy: { createdAt: 'desc' },
      take: SCENARIO_GAP,
    });
    const recent = latest.map(
      (row) => scenarioOf(row.id, customerById.get(row.customerId)!.audience).key,
    );
    const id = freshTicketId(this.random, customer, recent);
    const { scenario, subject, description } = storyOf(id, customer);
    const category = CATEGORY[scenario.category];
    const channel = channelOf(id, customer);
    const content = { id, subject, description, categoryId: category.id };

    if (isByStaff(channel)) {
      const free = category.team.members.filter((member) => !notNow.has(member.id));
      if (!free.length) return false;
      const creator = rollPick(id, 'creator', free);
      await tickets.createAsStaff(staffActor(creator), {
        ...content,
        customerId: customer.id,
        channel: channel as 'phone' | 'internal',
        priority: scenario.priority,
        teamId: category.team.id,
        assigneeId: creator.id,
        tagIds: scenario.tags.map((key) => TAG[key].id),
      });
    } else await tickets.createAsCustomer(customerActor(customer), content, { channel });
    return true;
  }

  // ─── What each ticket is waiting for ────────────────────────────────────────

  private actionsOf(ticket: TicketRow): Action[] {
    const customer = customerById.get(ticket.customerId);
    const story = customer && storyOf(ticket.id, customer);
    // Somebody using a demo account can write a ticket of their own: that one has no script.
    const script = story?.description === ticket.description ? story : null;
    const actions = [
      this.route(ticket),
      this.breachRemark(ticket),
      script && this.triage(ticket, script),
      script && this.reassign(ticket),
      this.converse(ticket, script, customer),
      script && this.rate(ticket, script, customer!),
    ];
    return actions.filter((action) => !!action);
  }

  /** A supervisor sends a ticket without a team to the one of its category. */
  private route(ticket: TicketRow): Action | null {
    if (ticket.assigneeId || ticket.status === 'resolved') return null;
    const own = TEAMS.find((team) => team.id === ticket.teamId);
    // The other strategies assign on their own.
    if (ticket.teamId && own?.strategy !== 'manual') return null;
    const key = categoryKeyOf(ticket.categoryId);
    const team = own ?? CATEGORY[key ?? 'general'].team;
    const lead = key || own ? team.lead : DEMO_SUPERVISOR;
    return {
      at: ticket.createdAt.getTime() + routeDelay(ticket.id),
      actorId: lead.id,
      run: () =>
        this.deps.tickets.assign(staffActor(lead), Number(ticket.number), {
          teamId: team.id,
          ...(team.strategy === 'manual' && {
            assigneeId: rollPick(ticket.id, 'assignee', team.members).id,
          }),
        }),
    };
  }

  /** The agent sets the priority and the tags before answering. */
  private triage(ticket: TicketRow, story: Story): Action | null {
    const agent = this.assigneeOf(ticket);
    if (!agent || ticket.status !== 'open' || ticket.firstRespondedAt) return null;
    const { priority } = story.scenario;
    const untouched = !ticket.events.some((event) => event.type === 'priority_changed');
    const setPriority = untouched && ticket.priority === 'medium' && priority !== 'medium';
    const tags = story.scenario.tags
      .map((key) => TAG[key].id)
      .filter((id) => !ticket.tags.some((tag) => tag.tagId === id));
    if (!setPriority && !tags.length) return null;
    const { tickets } = this.deps;
    const number = Number(ticket.number);
    return {
      at: assignedAt(ticket) + triageDelay(ticket.id),
      actorId: agent.id,
      run: async () => {
        if (setPriority) await tickets.update(staffActor(agent), number, { priority });
        for (const tagId of tags) await tickets.addTag(staffActor(agent), number, tagId);
      },
    };
  }

  private reassign(ticket: TicketRow): Action | null {
    const move = reassignment(ticket.id);
    const team = TEAMS.find((item) => item.id === ticket.teamId);
    const agent = this.assigneeOf(ticket);
    if (!move || !team || !agent || !['open', 'pending'].includes(ticket.status)) return null;
    const moved = ticket.events.some((event) => {
      const { reason } = event.data as { reason?: string | null };
      return event.type === 'assigned' && !!reason && reassignReasons.includes(reason);
    });
    const others = team.members.filter((member) => member.id !== agent.id);
    if (moved || !others.length) return null;
    return {
      at: firstAssignedAt(ticket) + move.delay,
      actorId: team.lead.id,
      run: () =>
        this.deps.tickets.assign(staffActor(team.lead), Number(ticket.number), {
          assigneeId: rollPick(ticket.id, 'reassigned', others).id,
          reason: move.reason,
        }),
    };
  }

  /** The supervisor leaves a note on some overdue tickets. */
  private breachRemark(ticket: TicketRow): Action | null {
    const team = TEAMS.find((item) => item.id === ticket.teamId);
    const breach = ticket.events.find((event) => event.type === 'sla_breached');
    const remark = breachNote(ticket.id);
    if (!team || !breach || !remark || !ticket.assigneeId || ticket.status !== 'open') return null;
    if (ticket.messages.some((message) => breachNotes.includes(message.body))) return null;
    return {
      at: breach.createdAt.getTime() + remark.delay,
      actorId: team.lead.id,
      run: () => this.say(ticket, staffActor(team.lead), team.lead.fullName, remark.text, true),
    };
  }

  /** The next line of the conversation. */
  private converse(
    ticket: TicketRow,
    story: Story | null,
    customer: SeedCustomer | undefined,
  ): Action | null {
    const agent = this.assigneeOf(ticket);
    if (!agent) return null;
    const lines =
      story?.lines ??
      linesForVisitor(
        ticket.id,
        categoryKeyOf(ticket.categoryId) ?? 'general',
        ticket.customer.fullName,
      );
    const talk = ticket.messages.filter((message) => !breachNotes.includes(message.body));
    const index = nextLine(
      lines,
      talk.map((message) => ({
        by: message.authorType === 'customer' ? 'customer' : 'agent',
        internal: message.isInternal,
        body: message.body,
      })),
    );
    const from = Math.max(assignedAt(ticket), talk.at(-1)?.createdAt.getTime() ?? 0);
    const line = lines[index];
    if (!line) return this.wrapUp(ticket, lines, agent, story && customer ? customer : null, from);

    if (ticket.status === 'resolved' && index !== story?.reopensAt) return null;
    const person = line.by === 'customer' ? (story ? customer : undefined) : agent;
    // The next word belongs to a visitor.
    if (!person || !line.text) return null;
    const actor = line.by === 'customer' ? customerActor(customer!) : staffActor(agent);
    const longWait = story?.scenario.category === 'onboarding' && ticket.status === 'on_hold';
    return {
      at: lineDueAt(ticket, line, index, from, longWait),
      actorId: person.id,
      run: () => this.deliver(ticket, actor, person.fullName, line),
    };
  }

  /** The story is over and the ticket is still open: somebody kept talking, or left it there. */
  private wrapUp(
    ticket: TicketRow,
    lines: readonly Line[],
    agent: SeedStaff,
    customer: SeedCustomer | null,
    from: number,
  ): Action | null {
    if (ticket.status === 'resolved') return null;
    const number = Number(ticket.number);
    const last = ticket.messages.findLast((message) => !message.isInternal);
    if (last?.authorType !== 'customer') {
      if (ticket.status !== 'open') return null;
      return {
        at: from + 30 * MINUTE,
        actorId: agent.id,
        run: () =>
          this.deps.tickets.changeStatus(staffActor(agent), number, { status: 'resolved' }),
      };
    }
    // The customer said it was solved and only the status is missing.
    if (customer && lines.at(-1)?.status === 'resolved' && lines.at(-1)?.text === last.body) {
      return {
        at: from,
        actorId: customer.id,
        run: () =>
          this.deps.tickets.changeStatus(customerActor(customer), number, { status: 'resolved' }),
      };
    }
    const text = followUps.find((body) => !ticket.messages.some((m) => m.body === body));
    const answer: Line = { by: 'agent', text: text ?? '', status: 'resolved' };
    return {
      at: lineDueAt(ticket, answer, lines.length + ticket.messages.length, from),
      actorId: agent.id,
      run: () =>
        text
          ? this.deliver(ticket, staffActor(agent), agent.fullName, answer)
          : this.deps.tickets.changeStatus(staffActor(agent), number, { status: 'resolved' }),
    };
  }

  private rate(ticket: TicketRow, story: Story, customer: SeedCustomer): Action | null {
    if (ticket.status !== 'resolved' || !ticket.resolvedAt) return null;
    const complaint = story.reopensAt === null ? null : story.lines[story.reopensAt]!.text;
    if (complaint && !ticket.messages.some((message) => message.body === complaint)) return null;
    const vote = ratingOf(
      ticket.id,
      ticket.slaFirstResponseState === 'breached' || ticket.slaResolutionState === 'breached',
    );
    if (!vote) return null;
    return {
      at: ticket.resolvedAt.getTime() + vote.delay,
      actorId: customer.id,
      run: () =>
        this.deps.tickets.rate(customerActor(customer), Number(ticket.number), {
          rating: vote.rating,
          comment: vote.comment,
        }),
    };
  }

  // ─── Doing it ───────────────────────────────────────────────────────────────

  private async deliver(ticket: TicketRow, actor: Actor, name: string, line: Line): Promise<void> {
    const staffStatus = actor.kind === 'staff' ? line.status : undefined;
    await this.say(ticket, actor, name, line.text, !!line.note, staffStatus);
    if (actor.kind === 'customer' && line.status) {
      await this.deps.tickets.changeStatus(actor, Number(ticket.number), { status: 'resolved' });
    }
  }

  /** Reads what is new, types for a moment if somebody is looking, and sends. */
  private async say(
    ticket: TicketRow,
    actor: Actor,
    name: string,
    body: string,
    isInternal: boolean,
    status?: Line['status'],
  ): Promise<void> {
    const { db, messages, live, typingMs = 3500 } = this.deps;
    const number = Number(ticket.number);
    const last = ticket.messages.findLast((m) => actor.kind === 'staff' || !m.isInternal);
    if (last) await messages.markReadByNumber(actor, number, last.id);
    if (actor.kind === 'staff') {
      await db.notification.updateMany({
        where: { userId: actor.id, ticketId: ticket.id, readAt: null },
        data: { readAt: new Date() },
      });
    }
    if (typingMs && live.isWatched(ticket.id)) {
      const signal = { ticketId: ticket.id, actor, name, isInternal };
      live.typing({ ...signal, isTyping: true });
      await new Promise((resolve) => setTimeout(resolve, typingMs));
      live.typing({ ...signal, isTyping: false });
    }
    await messages.send(actor, number, { body, isInternal, attachmentIds: [], status });
  }

  private assigneeOf(ticket: TicketRow): SeedStaff | null {
    return staffById.get(ticket.assigneeId ?? '') ?? null;
  }
}

const isAssignment = (event: TicketRow['events'][number]) =>
  ['assigned', 'auto_assigned', 'escalated'].includes(event.type);
const firstAssignedAt = (ticket: TicketRow) =>
  (ticket.events.find(isAssignment)?.createdAt ?? ticket.createdAt).getTime();
const assignedAt = (ticket: TicketRow) =>
  (ticket.events.findLast(isAssignment)?.createdAt ?? ticket.createdAt).getTime();
