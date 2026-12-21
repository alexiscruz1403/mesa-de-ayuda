import type {
  MatchMode,
  RuleAction,
  RuleCondition,
  RuleField,
  TicketChannel,
  TicketPriority,
} from '@helpdesk/shared';

/**
 * Assignment rules engine (RF-38, RF-39, SPEC §5.6). Pure: it gets the ticket's facts and the
 * active rules in order, and says which rules match and what they want done.
 */

export interface TicketFacts {
  subject: string;
  priority: TicketPriority;
  channel: TicketChannel;
  categoryId: string | null;
  departmentId: string | null;
  companyId: string | null;
}

export interface EngineRule {
  id: string;
  name: string;
  matchMode: MatchMode;
  conditions: RuleCondition[];
  actions: RuleAction[];
  stopProcessing: boolean;
}

export interface RuleRef {
  id: string;
  name: string;
}

export interface EngineResult {
  matched: RuleRef[];
  teamId: string | null;
  assigneeId: string | null;
  priority: TicketPriority | null;
  tagIds: string[];
  /** Which rule decided each value, for the activity log. */
  source: {
    team: RuleRef | null;
    assignee: RuleRef | null;
    priority: RuleRef | null;
    tags: Record<string, RuleRef>;
  };
}

/** Lowercase and without accents: «Facturación» matches «facturacion». */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
}

/** «factura, cobro» → any of the two words. */
function keywords(value: string): string[] {
  return value.split(',').map(normalize).filter(Boolean);
}

function factOf(facts: TicketFacts, field: RuleField): string | null {
  switch (field) {
    case 'subject':
      return facts.subject;
    case 'priority':
      return facts.priority;
    case 'channel':
      return facts.channel;
    case 'category':
      return facts.categoryId;
    case 'department':
      return facts.departmentId;
    case 'company':
      return facts.companyId;
  }
}

export function matchesCondition(facts: TicketFacts, condition: RuleCondition): boolean {
  const fact = factOf(facts, condition.field);
  const value = condition.value;
  switch (condition.op) {
    case 'contains':
    case 'not_contains': {
      const text = normalize(fact ?? '');
      const words = keywords(Array.isArray(value) ? value.join(',') : value);
      const found = words.some((word) => text.includes(word));
      return condition.op === 'contains' ? found : !found;
    }
    case 'eq':
      return fact !== null && fact === value;
    case 'neq':
      return fact !== value;
    case 'in':
      return fact !== null && (Array.isArray(value) ? value : [value]).includes(fact);
  }
}

export function matchesRule(facts: TicketFacts, rule: EngineRule): boolean {
  if (rule.conditions.length === 0) return false;
  const test = (condition: RuleCondition) => matchesCondition(facts, condition);
  return rule.matchMode === 'any' ? rule.conditions.some(test) : rule.conditions.every(test);
}

/**
 * Evaluates the rules in order. The first rule that sets a team, an agent or a priority wins that
 * field; tags add up. A matching rule with `stopProcessing` ends the evaluation.
 */
export function evaluate(facts: TicketFacts, rules: readonly EngineRule[]): EngineResult {
  const result: EngineResult = {
    matched: [],
    teamId: null,
    assigneeId: null,
    priority: null,
    tagIds: [],
    source: { team: null, assignee: null, priority: null, tags: {} },
  };
  for (const rule of rules) {
    if (!matchesRule(facts, rule)) continue;
    const ref = { id: rule.id, name: rule.name };
    result.matched.push(ref);
    for (const action of rule.actions) {
      switch (action.type) {
        case 'set_team':
          if (result.teamId === null) {
            result.teamId = action.value;
            result.source.team = ref;
          }
          break;
        case 'set_assignee':
          if (result.assigneeId === null) {
            result.assigneeId = action.value;
            result.source.assignee = ref;
          }
          break;
        case 'set_priority':
          if (result.priority === null) {
            result.priority = action.value;
            result.source.priority = ref;
          }
          break;
        case 'add_tag':
          if (!result.tagIds.includes(action.value)) {
            result.tagIds.push(action.value);
            result.source.tags[action.value] = ref;
          }
          break;
      }
    }
    if (rule.stopProcessing) break;
  }
  return result;
}
