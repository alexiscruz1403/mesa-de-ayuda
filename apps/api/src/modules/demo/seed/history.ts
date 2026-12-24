import type { NotificationType, SlaState, TicketChannel, TicketEventType } from '@helpdesk/shared';
import type { Prisma } from '../../../generated/prisma/client';
import { evaluate } from '../../automation/rules-engine';
import {
  type SlaPatch,
  type SlaTicket,
  onCreate,
  onFirstResponse,
  onPolicyChange,
  onStatusChange,
} from '../../sla/sla.calc';
import { DAY, HOUR, MINUTE, startOfDay } from '../clock';
import { type Random, pickOne, randomId, roll, rollBetween, rollPick } from '../random';
import { type Story, scenarioOf, storyOf } from '../scenarios';
import {
  AUTO_CLOSE,
  arrivalsPerHour,
  breachNote,
  channelOf,
  isByStaff,
  lineDueAt,
  ratingOf,
  reassignment,
  routeDelay,
  triageDelay,
} from '../timing';
import { POLICIES } from './calendar.data';
import { CATEGORY, RULES, TAG, TAGS } from './catalog.data';
import { CUSTOMERS, DEMO_CUSTOMER, type SeedCustomer } from './companies.data';
import { type SeedStaff, type SeedTeam, TEAMS } from './organization.data';

/** Days with everything that happened on each ticket; the older ones only feed the reports. */
export const FULL_DAYS = 7;
export const LIGHT_DAYS = 83;
/** Notifications of the last hours: older ones would only bury them. */
const NOTIFICATION_HOURS = 30;
/** Scripts that cannot repeat until this many tickets later. */
export const SCENARIO_GAP = 14;

export interface HistoryAttachment {
  id: string;
  ticketId: string;
  messageId: string;
  fileName: string;
  customerId: string | null;
  userId: string | null;
  createdAt: Date;
}

export interface History {
  tickets: Prisma.TicketCreateManyInput[];
  tags: Prisma.TicketTagCreateManyInput[];
  events: Prisma.TicketEventCreateManyInput[];
  messages: Prisma.MessageCreateManyInput[];
  reads: Prisma.TicketReadCreateManyInput[];
  ratings: Prisma.CsatRatingCreateManyInput[];
  notifications: Prisma.NotificationCreateManyInput[];
  attachments: HistoryAttachment[];
  nextNumber: number;
}

type Who = { user: SeedStaff } | { customer: SeedCustomer } | null;
const actorColumns = (who: Who) => {
  if (!who) return { actorType: 'system' as const };
  return 'user' in who
    ? { actorType: 'user' as const, actorUserId: who.user.id }
    : { actorType: 'customer' as const, actorCustomerId: who.customer.id };
};
const personRef = (person: SeedStaff) => ({ id: person.id, name: person.fullName });
const teamRef = (team: SeedTeam) => ({ id: team.id, name: team.name });
const engineRules = RULES.map((rule) => ({ ...rule }));

type State = SlaTicket & {
  priority: keyof typeof POLICIES;
  resolvedAt: Date | null;
  closedAt: Date | null;
  lastCustomerMessageAt: Date | null;
  lastAgentMessageAt: Date | null;
};

/**
 * One ticket from its creation until now, following its script with the timing of the simulator and
 * the SLA rules of the app. Whatever is due later is left for the simulator.
 */
class TicketLife {
  readonly events: (Prisma.TicketEventCreateManyInput & { createdAt: Date })[] = [];
  readonly messages: (Prisma.MessageCreateManyInput & { id: string; createdAt: Date })[] = [];
  readonly notifications: Prisma.NotificationCreateManyInput[] = [];
  readonly tagIds = new Set<string>();
  rating: Prisma.CsatRatingCreateManyInput | null = null;
  state: State;
  team: SeedTeam | null = null;
  assignee: SeedStaff | null = null;
  creator: SeedStaff | null = null;
  mergedInto: TicketLife | null = null;
  number = 0;
  private escalated = false;
  /** Things that happen on their own while the conversation goes on. */
  private extras: { at: number; run: (at: number) => void }[] = [];

  constructor(
    readonly id: string,
    readonly createdAt: number,
    readonly customer: SeedCustomer,
    readonly channel: TicketChannel,
    readonly story: Story,
    private readonly now: number,
    /** With every detail, or only what the reports need. */
    readonly full: boolean,
  ) {
    this.state = {
      createdAt: new Date(createdAt),
      status: 'new',
      priority: 'medium',
      slaPolicyId: null,
      firstResponseDueAt: null,
      firstResponseWarnAt: null,
      resolutionDueAt: null,
      resolutionWarnAt: null,
      firstRespondedAt: null,
      slaPausedAt: null,
      slaPausedMinutes: 0,
      slaFirstResponseState: 'ok',
      slaResolutionState: 'ok',
      resolvedAt: null,
      closedAt: null,
      lastCustomerMessageAt: null,
      lastAgentMessageAt: null,
      ...onCreate(new Date(createdAt), POLICIES.medium),
    };
  }

  get categoryTeam(): SeedTeam {
    return CATEGORY[this.story.scenario.category].team;
  }

  live(): this {
    const assignedAt = this.open();
    if (assignedAt !== null) this.talk(assignedAt);
    if (this.state.status !== 'resolved' && this.state.status !== 'closed') this.tick(this.now);
    return this;
  }

  // ─── Creation, rules and assignment ─────────────────────────────────────────

  /** Returns when somebody took the ticket, or null if it still waits. */
  private open(): number | null {
    const { scenario } = this.story;
    const at = this.createdAt;
    if (isByStaff(this.channel)) {
      this.team = this.categoryTeam;
      this.assignee = this.creator = rollPick(this.id, 'creator', this.team.members);
      this.setPriority(scenario.priority, at);
      const who = { user: this.creator };
      this.event(at, who, 'created', { channel: this.channel, priority: scenario.priority });
      this.event(at, who, 'team_changed', { from: null, to: teamRef(this.team) });
      this.event(at, who, 'assigned', { from: null, to: personRef(this.assignee) });
      this.state.status = 'open';
      for (const key of scenario.tags) this.tag(TAG[key].id, at, who);
      return at;
    }

    const who = { customer: this.customer };
    this.event(at, who, 'created', { channel: this.channel, priority: 'medium' });
    const category = CATEGORY[scenario.category];
    const result = evaluate(
      {
        subject: this.story.subject,
        priority: 'medium',
        channel: this.channel,
        categoryId: category.id,
        departmentId: category.team.departmentId,
        companyId: this.customer.companyId,
      },
      engineRules,
    );
    for (const rule of result.matched) this.detail(at, null, 'rule_applied', { rule });
    this.team = TEAMS.find((team) => team.id === result.teamId) ?? null;
    if (this.team) {
      this.detail(at, null, 'team_changed', {
        from: null,
        to: teamRef(this.team),
        reason: null,
        rule: result.source.team,
      });
    }
    if (result.priority && result.priority !== this.state.priority) {
      this.detail(at, null, 'priority_changed', {
        from: this.state.priority,
        to: result.priority,
        rule: result.source.priority,
      });
      this.setPriority(result.priority, at);
    }
    for (const tagId of result.tagIds) {
      this.tag(tagId, at, null, result.source.tags[tagId]);
    }

    let assignedAt = at;
    if (!this.team || this.team.strategy === 'manual') {
      assignedAt = at + routeDelay(this.id);
      if (assignedAt > this.now) return null;
      this.tick(assignedAt);
      const lead = { user: (this.team ?? this.categoryTeam).lead };
      if (!this.team) {
        this.team = this.categoryTeam;
        this.event(assignedAt, lead, 'team_changed', {
          from: null,
          to: teamRef(this.team),
          reason: null,
        });
      }
      if (this.team.strategy === 'manual') this.assignTo(this.pick(), assignedAt, lead);
    }
    if (!this.assignee) {
      const agent = this.pick();
      this.event(assignedAt, null, 'auto_assigned', {
        to: personRef(agent),
        strategy: this.team.strategy,
        rule: result.source.team,
        team: teamRef(this.team),
      });
      this.assignee = agent;
      this.notify(agent, assignedAt, 'ticket_assigned', { by: null });
    }
    this.detail(assignedAt, null, 'status_changed', { from: 'new', to: 'open', reason: null });
    this.state.status = 'open';
    this.triage(assignedAt + triageDelay(this.id));
    return assignedAt;
  }

  private pick(): SeedStaff {
    return rollPick(this.id, 'assignee', this.team!.members);
  }

  private assignTo(agent: SeedStaff, at: number, by: { user: SeedStaff }, reason?: string): void {
    this.event(at, by, 'assigned', {
      from: this.assignee && personRef(this.assignee),
      to: personRef(agent),
      reason: reason ?? null,
    });
    this.assignee = agent;
    this.notify(agent, at, 'ticket_assigned', { by: by.user.fullName });
  }

  /** The agent sets the priority (unless a rule did) and the tags. */
  private triage(at: number): void {
    if (at > this.now) return;
    const who = { user: this.assignee! };
    const { priority, tags } = this.story.scenario;
    if (this.state.priority === 'medium' && priority !== 'medium') {
      this.tick(at);
      this.detail(at, who, 'priority_changed', { from: 'medium', to: priority });
      this.setPriority(priority, at);
    }
    for (const key of tags) this.tag(TAG[key].id, at, who);
  }

  // ─── Conversation ───────────────────────────────────────────────────────────

  private talk(assignedAt: number): void {
    const { lines, scenario } = this.story;
    const move = reassignment(this.id);
    const others = this.team!.members.filter((member) => member !== this.assignee);
    if (this.full && move && others.length) {
      this.extras.push({
        at: assignedAt + move.delay,
        run: (at) =>
          this.assignTo(
            rollPick(this.id, 'reassigned', others),
            at,
            { user: this.team!.lead },
            move.reason,
          ),
      });
    }

    let from = assignedAt;
    const lastReply = lines.findLastIndex((line) => line.by === 'agent' && !line.note);
    for (const [index, line] of lines.entries()) {
      const longWait = scenario.category === 'onboarding' && this.state.status === 'on_hold';
      const due = lineDueAt(
        { ...this.state, id: this.id, channel: this.channel },
        line,
        index,
        from,
        longWait,
      );
      this.runExtras(Math.min(due, this.now));
      if (due > this.now) return;
      this.tick(due);
      const who = line.by === 'customer' ? { customer: this.customer } : { user: this.assignee! };
      if (this.full || (!line.note && (index === 0 || index === lastReply))) {
        this.message(due, who, line.text, line.note ?? false);
      }
      from = due;
      if (line.note) continue;

      if (line.by === 'customer') {
        this.state.lastCustomerMessageAt = new Date(due);
        if (this.state.status === 'pending' || this.state.status === 'resolved') {
          this.changeStatus('open', due, who);
        }
      } else {
        this.state.lastAgentMessageAt = new Date(due);
        if (!this.state.firstRespondedAt) {
          this.patch(onFirstResponse(this.state, new Date(due)), due);
        }
      }
      if (line.status) this.changeStatus(line.status, due, who);
    }
    this.runExtras(this.now);
    if (this.state.status === 'resolved') this.finish();
  }

  /** The rating, and the closing after a week. */
  private finish(): void {
    const resolvedAt = this.state.resolvedAt!.getTime();
    const late =
      this.state.slaFirstResponseState === 'breached' ||
      this.state.slaResolutionState === 'breached';
    const vote = ratingOf(this.id, late);
    if (vote && resolvedAt + vote.delay < this.now) {
      const at = resolvedAt + vote.delay;
      this.rating = {
        ticketId: this.id,
        rating: vote.rating,
        comment: vote.comment ?? null,
        createdAt: new Date(at),
      };
      this.detail(at, { customer: this.customer }, 'csat_rated', { rating: vote.rating });
      this.notify(this.assignee!, at, 'csat_received', {
        rating: vote.rating,
        preview: vote.comment ?? null,
      });
    }
    const byHand = roll(this.id, 'closed-by-hand') < 0.12;
    const closedAt =
      resolvedAt + (byHand ? rollBetween(this.id, 'close', 6, 40) * HOUR : AUTO_CLOSE);
    if (closedAt >= this.now) return;
    if (byHand) this.changeStatus('closed', closedAt, { user: this.assignee! });
    else {
      this.state.status = 'closed';
      this.state.closedAt = new Date(closedAt);
      this.event(closedAt, null, 'auto_closed', { days: AUTO_CLOSE / DAY });
    }
  }

  // ─── Changes ────────────────────────────────────────────────────────────────

  private changeStatus(to: State['status'], at: number, who: Who): void {
    const from = this.state.status;
    if (from === to) return;
    const patch = onStatusChange(this.state, to, new Date(at), POLICIES[this.state.priority]);
    const reopened = from === 'resolved' && to !== 'closed';
    const matters = to === 'resolved' || to === 'closed' || reopened;
    if (this.full || matters) {
      this.event(at, who, reopened ? 'reopened' : 'status_changed', { from, to, reason: null });
    }
    this.state.status = to;
    if (to === 'resolved') this.state.resolvedAt = new Date(at);
    else if (to === 'closed') this.state.closedAt = new Date(at);
    else if (from === 'resolved') this.state.resolvedAt = null;
    this.patch(patch, at);
  }

  private setPriority(priority: State['priority'], at: number): void {
    this.state.priority = priority;
    this.patch(onPolicyChange(this.state, POLICIES[priority], new Date(at)), at);
  }

  private patch(patch: SlaPatch, at: number): void {
    const met = (key: 'slaFirstResponseState' | 'slaResolutionState') =>
      patch[key] === 'met' && this.state[key] !== 'met';
    if (met('slaFirstResponseState'))
      this.detail(at, null, 'sla_met', { target: 'first_response' });
    if (met('slaResolutionState')) this.detail(at, null, 'sla_met', { target: 'resolution' });
    Object.assign(this.state, patch);
  }

  private tag(tagId: string, at: number, who: Who, rule?: { id: string; name: string }): void {
    if (this.tagIds.has(tagId)) return;
    this.tagIds.add(tagId);
    const { id, name, color } = TAGS.find((tag) => tag.id === tagId)!;
    this.detail(at, who, 'tag_added', { tag: { id, name, color }, ...(rule && { rule }) });
  }

  // ─── SLA ────────────────────────────────────────────────────────────────────

  /** What the job that checks the SLA every minute would have done until `at`. */
  private tick(at: number): void {
    if (this.state.slaPausedAt || !['new', 'open'].includes(this.state.status)) return;
    if (!this.state.firstRespondedAt) {
      this.raise('first_response', 'slaFirstResponseState', at);
    }
    this.raise('resolution', 'slaResolutionState', at);
  }

  private raise(
    target: 'first_response' | 'resolution',
    key: 'slaFirstResponseState' | 'slaResolutionState',
    at: number,
  ): void {
    const [warnAt, dueAt] =
      target === 'first_response'
        ? [this.state.firstResponseWarnAt!, this.state.firstResponseDueAt!]
        : [this.state.resolutionWarnAt!, this.state.resolutionDueAt!];
    const data = { target, dueAt: dueAt.toISOString() };
    const alert = { target, priority: this.state.priority, dueAt: dueAt.toISOString() };
    const set = (state: SlaState) => (this.state[key] = state);
    if (this.state[key] === 'ok' && warnAt.getTime() <= at) {
      set('warning');
      this.detail(warnAt.getTime(), null, 'sla_warning', data);
      if (this.assignee) this.notify(this.assignee, warnAt.getTime(), 'sla_warning', alert);
    }
    if (this.state[key] !== 'warning' || dueAt.getTime() >= at) return;
    set('breached');
    const breachedAt = dueAt.getTime() + 20_000;
    this.event(breachedAt, null, 'sla_breached', data);
    if (!this.team) return;
    this.notify(this.team.lead, breachedAt, 'sla_breached', alert);
    if (!this.assignee) return;
    this.notify(this.assignee, breachedAt, 'sla_breached', alert);
    if (this.state.priority === 'urgent') this.escalate(target, breachedAt);
    const remark = breachNote(this.id);
    if (this.full && remark && !this.extras.some((extra) => extra.at > breachedAt)) {
      this.extras.push({
        at: breachedAt + remark.delay,
        run: (time) => this.message(time, { user: this.team!.lead }, remark.text, true),
      });
    }
  }

  private escalate(target: string, at: number): void {
    const others = this.team!.members.filter((member) => member !== this.assignee);
    if (this.escalated || !others.length) return;
    this.escalated = true;
    const from = this.assignee!;
    const to = rollPick(this.id, 'escalated', others);
    this.event(at + 1000, null, 'escalated', {
      from: personRef(from),
      to: personRef(to),
      target,
      team: teamRef(this.team!),
    });
    this.assignee = to;
    this.notify(from, at + 1000, 'ticket_escalated', { to: to.fullName });
    this.notify(to, at + 1000, 'ticket_assigned', { by: null });
  }

  private runExtras(until: number): void {
    const due = this.extras.filter((extra) => extra.at <= until);
    this.extras = this.extras.filter((extra) => extra.at > until);
    if (this.state.status === 'resolved') return;
    for (const extra of due) extra.run(extra.at);
  }

  // ─── Rows ───────────────────────────────────────────────────────────────────

  event(at: number, who: Who, type: TicketEventType, data: object): void {
    this.events.push({
      ticketId: this.id,
      ...actorColumns(who),
      type,
      data,
      // One millisecond apart, so the history keeps the order of what happened at once.
      createdAt: new Date(at + this.events.length),
    });
  }

  /** An event that the reports do not need. */
  private detail(at: number, who: Who, type: TicketEventType, data: object): void {
    if (this.full) this.event(at, who, type, data);
  }

  private message(at: number, who: NonNullable<Who>, body: string, isInternal: boolean): void {
    const author =
      'user' in who
        ? { authorType: 'user' as const, authorUserId: who.user.id }
        : { authorType: 'customer' as const, authorCustomerId: who.customer.id };
    this.messages.push({
      id: '',
      ticketId: this.id,
      ...author,
      body,
      isInternal,
      createdAt: new Date(at),
    });
    const reader = 'user' in who && who.user === this.assignee ? null : this.assignee;
    if (!reader) return;
    this.notify(reader, at, 'new_message', {
      by: 'user' in who ? who.user.fullName : who.customer.fullName,
      preview: body.length > 140 ? `${body.slice(0, 139)}…` : body,
      attachments: 0,
      isInternal,
    });
  }

  private notify(to: SeedStaff, at: number, type: NotificationType, data: object): void {
    if (at < this.now - NOTIFICATION_HOURS * HOUR) return;
    const age = this.now - at;
    const read = age > 5 * HOUR || roll(this.id, `read-${this.notifications.length}`) < 0.55;
    this.notifications.push({
      userId: to.id,
      type,
      ticketId: this.id,
      data,
      createdAt: new Date(at),
      readAt: read ? new Date(at + Math.min(age, 25 * MINUTE)) : null,
    });
  }

  row(): Prisma.TicketCreateManyInput {
    const last = Math.max(
      ...this.events.map((event) => event.createdAt.getTime()),
      ...this.messages.map((message) => message.createdAt.getTime()),
    );
    const team = this.team;
    return {
      ...this.state,
      id: this.id,
      number: this.number,
      subject: this.story.subject,
      description: this.story.description,
      channel: this.channel,
      customerId: this.customer.id,
      categoryId: CATEGORY[this.story.scenario.category].id,
      departmentId: (team ?? this.categoryTeam).departmentId,
      teamId: team?.id ?? null,
      assigneeId: this.assignee?.id ?? null,
      createdByUserId: this.creator?.id ?? null,
      mergedIntoId: this.mergedInto?.id ?? null,
      updatedAt: new Date(Math.min(last, this.now)),
    };
  }
}

// ─── The whole history ────────────────────────────────────────────────────────

const byAudience = {
  bodegon: CUSTOMERS.filter((c) => c.audience === 'bodegon'),
  ruta: CUSTOMERS.filter((c) => c.audience === 'ruta'),
  general: CUSTOMERS.filter((c) => c.audience === 'general'),
};

/** Who writes next: six out of ten tickets come from the two big accounts. */
export function pickCustomer(random: Random): SeedCustomer {
  const share = random();
  if (share < 0.05) return DEMO_CUSTOMER;
  if (share < 0.32) return pickOne(random, byAudience.bodegon);
  if (share < 0.62) return pickOne(random, byAudience.ruta);
  return pickOne(random, byAudience.general);
}

/** An id whose script is not among the recent ones. */
export function freshTicketId(
  random: Random,
  customer: SeedCustomer,
  recent: readonly string[],
): string {
  let id = randomId(random);
  for (let i = 0; i < 40 && recent.includes(scenarioOf(id, customer.audience).key); i++) {
    id = randomId(random);
  }
  return id;
}

/** Creation times of a day, following the rhythm of the simulator. */
function arrivalsOn(day: number, until: number, volume: number, random: Random): number[] {
  const times: number[] = [];
  for (let hour = 0; hour < 24; hour++) {
    const start = day + hour * HOUR;
    let expected = arrivalsPerHour(start) * volume;
    for (; expected > 0; expected--) {
      if (expected >= 1 || random() < expected) times.push(start + random() * HOUR);
    }
  }
  return times.filter((at) => at < until);
}

const breathe = () => new Promise<void>((resolve) => setImmediate(resolve));

export async function buildHistory(
  now: number,
  random: Random = Math.random,
  days = { full: FULL_DAYS, light: LIGHT_DAYS },
): Promise<History> {
  const today = startOfDay(now);
  const fullFrom = today - (days.full - 1) * DAY;
  const total = days.full + days.light;
  const times: number[] = [];
  for (let ago = total - 1; ago >= 0; ago--) {
    // A slow upward trend and some noise between days.
    const volume = (0.82 + 0.18 * (1 - ago / total)) * (0.88 + 0.24 * random());
    times.push(...arrivalsOn(today - ago * DAY, now - MINUTE, volume, random));
  }
  times.sort((a, b) => a - b);

  const lives: TicketLife[] = [];
  const recent: string[] = [];
  const remember = (story: Story) => {
    recent.push(story.scenario.key);
    if (recent.length > SCENARIO_GAP) recent.shift();
  };
  const add = (createdAt: number, waitsForTriage = false): void => {
    const customer = pickCustomer(random);
    let id = freshTicketId(random, customer, recent);
    const waits = (ticketId: string) =>
      !isByStaff(channelOf(ticketId, customer)) &&
      channelOf(ticketId, customer) !== 'chat' &&
      ['general', 'onboarding'].includes(scenarioOf(ticketId, customer.audience).category) &&
      createdAt + routeDelay(ticketId) > now;
    for (let i = 0; waitsForTriage && i < 3000 && !waits(id); i++) id = randomId(random);
    const story = storyOf(id, customer);
    remember(story);
    lives.push(
      new TicketLife(
        id,
        createdAt,
        customer,
        channelOf(id, customer),
        story,
        now,
        createdAt >= fullFrom,
      ).live(),
    );
  };
  for (const [i, at] of times.entries()) {
    add(at);
    // The API may be serving requests meanwhile.
    if (i % 100 === 99) await breathe();
  }
  // Some work always waits for a supervisor, at any hour.
  for (const minutes of [13, 9, 6, 3]) add(now - minutes * MINUTE, true);

  const merges = duplicate(lives, now, random);
  lives.sort((a, b) => a.createdAt - b.createdAt);
  lives.forEach((life, i) => (life.number = 1001 + i));
  for (const { source, target, at } of merges) {
    const ref = (life: TicketLife) => ({
      id: life.id,
      number: life.number,
      subject: life.story.subject,
    });
    const lead = { user: target.team!.lead };
    source.event(at, lead, 'merged_into', { to: ref(target) });
    target.event(at, lead, 'merged_from', { from: ref(source) });
  }
  return collect(lives, now, random);
}

/** A few customers wrote twice about the same thing, and the supervisor merged the tickets. */
function duplicate(lives: TicketLife[], now: number, random: Random) {
  const merges: { source: TicketLife; target: TicketLife; at: number }[] = [];
  const candidates = lives.filter(
    (life) =>
      life.full &&
      life.team &&
      !life.creator &&
      life.state.status !== 'closed' &&
      life.createdAt < now - 3 * HOUR,
  );
  for (let i = 0; i < 4 && candidates.length; i++) {
    const [target] = candidates.splice(Math.floor(random() * candidates.length), 1);
    const createdAt = target!.createdAt + (10 + random() * 40) * MINUTE;
    const at = createdAt + (5 + random() * 30) * MINUTE;
    const source = new TicketLife(
      randomId(random),
      createdAt,
      target!.customer,
      'portal',
      target!.story,
      now,
      true,
    );
    source.event(createdAt, { customer: target!.customer }, 'created', {
      channel: 'portal',
      priority: 'medium',
    });
    source.team = target!.team;
    source.mergedInto = target!;
    Object.assign(source.state, {
      status: 'closed',
      closedAt: new Date(at),
      slaPausedAt: new Date(at),
    });
    lives.push(source);
    merges.push({ source, target: target!, at });
  }
  return merges;
}

/** Last message each side read: nobody has read what just arrived. */
function readsOf(life: TicketLife, now: number): Prisma.TicketReadCreateManyInput[] {
  const rows: Prisma.TicketReadCreateManyInput[] = [];
  const read = (byCustomer: boolean, reader: { userId: string } | { customerId: string }) => {
    const visible = life.messages.filter((m) => !byCustomer || !m.isInternal);
    const settled = visible.filter(
      (m, i) => i < visible.length - 1 || now - m.createdAt.getTime() > 40 * MINUTE,
    );
    const last = settled.at(-1);
    if (!last) return;
    const lastReadAt = new Date(Math.min(last.createdAt.getTime() + 2 * MINUTE, now));
    rows.push({ ticketId: life.id, ...reader, lastReadMessageId: last.id, lastReadAt });
  };
  read(true, { customerId: life.customer.id });
  if (life.assignee) read(false, { userId: life.assignee.id });
  return rows;
}

const MAX_ATTACHMENTS = 24;

/** The file of the script goes with the message that talks about it. */
function attachmentOf(life: TicketLife, random: Random): HistoryAttachment | null {
  const fileName = life.story.scenario.attachment;
  if (!fileName || !life.full) return null;
  const fromStaff = fileName.endsWith('.pdf');
  const visible = life.messages.filter((m) => !m.isInternal);
  const message = fromStaff
    ? visible.findLast((m) => m.authorUserId && m.body!.length > 60)
    : visible.find((m) => m.authorCustomerId);
  if (!message) return null;
  return {
    id: randomId(random),
    ticketId: life.id,
    messageId: message.id,
    fileName,
    customerId: message.authorCustomerId ?? null,
    userId: message.authorUserId ?? null,
    createdAt: message.createdAt,
  };
}

function collect(lives: TicketLife[], now: number, random: Random): History {
  for (const life of lives) {
    life.messages.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    for (const message of life.messages) message.id = randomId(random);
  }
  return {
    // Merged tickets point to another one, which has to exist already.
    tickets: [...lives]
      .sort((a, b) => Number(!!a.mergedInto) - Number(!!b.mergedInto))
      .map((life) => life.row()),
    tags: lives.flatMap((life) => [...life.tagIds].map((tagId) => ({ ticketId: life.id, tagId }))),
    events: lives.flatMap((life) => life.events),
    messages: lives.flatMap((life) => life.messages),
    reads: lives.filter((life) => life.full).flatMap((life) => readsOf(life, now)),
    ratings: lives.flatMap((life) => (life.rating ? [life.rating] : [])),
    notifications: lives.flatMap((life) => life.notifications),
    attachments: lives
      .map((life) => attachmentOf(life, random))
      .filter((file) => file !== null)
      .slice(-MAX_ATTACHMENTS),
    nextNumber: 1001 + lives.length,
  };
}
