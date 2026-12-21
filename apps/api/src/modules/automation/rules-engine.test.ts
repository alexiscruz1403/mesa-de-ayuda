import type { RuleCondition } from '@helpdesk/shared';
import { describe, expect, it } from 'vitest';
import { type EngineRule, type TicketFacts, evaluate, matchesCondition } from './rules-engine';

const facts: TicketFacts = {
  subject: 'No me llegó la Facturación de noviembre',
  priority: 'high',
  channel: 'portal',
  categoryId: 'cat-billing',
  departmentId: null,
  companyId: 'acme',
};

const cond = (c: RuleCondition) => matchesCondition(facts, c);

function rule(overrides: Partial<EngineRule> & Pick<EngineRule, 'id'>): EngineRule {
  return {
    name: overrides.id,
    matchMode: 'all',
    conditions: [{ field: 'priority', op: 'eq', value: 'high' }],
    actions: [],
    stopProcessing: true,
    ...overrides,
  };
}

describe('matchesCondition', () => {
  it('finds words in the subject without caring about case or accents', () => {
    expect(cond({ field: 'subject', op: 'contains', value: 'facturacion' })).toBe(true);
    expect(cond({ field: 'subject', op: 'contains', value: 'reembolso, NOVIEMBRE' })).toBe(true);
    expect(cond({ field: 'subject', op: 'contains', value: 'reembolso' })).toBe(false);
    expect(cond({ field: 'subject', op: 'not_contains', value: 'reembolso, cobro' })).toBe(true);
    expect(cond({ field: 'subject', op: 'not_contains', value: 'factur' })).toBe(false);
  });

  it('compares values with eq, neq and in', () => {
    expect(cond({ field: 'priority', op: 'eq', value: 'high' })).toBe(true);
    expect(cond({ field: 'channel', op: 'neq', value: 'email' })).toBe(true);
    expect(cond({ field: 'priority', op: 'in', value: ['urgent', 'high'] })).toBe(true);
    expect(cond({ field: 'company', op: 'in', value: ['globex'] })).toBe(false);
  });

  it('treats a missing value as no match for eq and in, and as different for neq', () => {
    expect(cond({ field: 'department', op: 'eq', value: 'dep-1' })).toBe(false);
    expect(cond({ field: 'department', op: 'in', value: ['dep-1'] })).toBe(false);
    expect(cond({ field: 'department', op: 'neq', value: 'dep-1' })).toBe(true);
  });
});

describe('evaluate', () => {
  it('needs every condition with «all» and one with «any»', () => {
    const conditions: RuleCondition[] = [
      { field: 'priority', op: 'eq', value: 'high' },
      { field: 'channel', op: 'eq', value: 'email' },
    ];
    expect(evaluate(facts, [rule({ id: 'all', conditions })]).matched).toEqual([]);
    expect(evaluate(facts, [rule({ id: 'any', conditions, matchMode: 'any' })]).matched).toEqual([
      { id: 'any', name: 'any' },
    ]);
  });

  it('stops at the first matching rule by default', () => {
    const result = evaluate(facts, [
      rule({ id: 'a', actions: [{ type: 'set_team', value: 'team-a' }] }),
      rule({ id: 'b', actions: [{ type: 'set_team', value: 'team-b' }] }),
    ]);
    expect(result.matched.map((r) => r.id)).toEqual(['a']);
    expect(result.teamId).toBe('team-a');
  });

  it('keeps going without stopProcessing: the first value wins, tags add up', () => {
    const a = { id: 'a', name: 'a' };
    const b = { id: 'b', name: 'b' };
    const result = evaluate(facts, [
      rule({
        id: 'a',
        stopProcessing: false,
        actions: [
          { type: 'set_team', value: 'team-a' },
          { type: 'add_tag', value: 'vip' },
        ],
      }),
      rule({
        id: 'b',
        actions: [
          { type: 'set_team', value: 'team-b' },
          { type: 'set_priority', value: 'urgent' },
          { type: 'add_tag', value: 'vip' },
          { type: 'add_tag', value: 'billing' },
        ],
      }),
      rule({ id: 'c', actions: [{ type: 'set_assignee', value: 'never' }] }),
    ]);
    expect(result).toEqual({
      matched: [a, b],
      teamId: 'team-a',
      assigneeId: null,
      priority: 'urgent',
      tagIds: ['vip', 'billing'],
      // Each value is credited to the rule that set it.
      source: { team: a, assignee: null, priority: b, tags: { vip: a, billing: b } },
    });
  });

  it('skips rules that do not match and rules without conditions', () => {
    const result = evaluate(facts, [
      rule({ id: 'low', conditions: [{ field: 'priority', op: 'eq', value: 'low' }] }),
      rule({ id: 'empty', conditions: [] }),
      rule({ id: 'hit', actions: [{ type: 'set_assignee', value: 'u1' }] }),
    ]);
    expect(result.matched.map((r) => r.id)).toEqual(['hit']);
    expect(result.assigneeId).toBe('u1');
  });
});
