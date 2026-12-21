import { describe, expect, it } from 'vitest';
import { createAssignmentRuleSchema, ruleConditionSchema } from './automation.js';
import { findOverlappingSlot, saveBusinessHoursSchema } from './sla.js';

const uuid = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';

describe('ruleConditionSchema', () => {
  it('accepts words in the subject and a list of priorities', () => {
    expect(
      ruleConditionSchema.safeParse({ field: 'subject', op: 'contains', value: 'factura' }).success,
    ).toBe(true);
    expect(
      ruleConditionSchema.safeParse({ field: 'priority', op: 'in', value: ['high', 'urgent'] })
        .success,
    ).toBe(true);
  });

  it('rejects an operator the field does not take', () => {
    expect(ruleConditionSchema.safeParse({ field: 'subject', op: 'eq', value: 'x' }).success).toBe(
      false,
    );
  });

  it('wants a list for `in` and a single value otherwise', () => {
    expect(
      ruleConditionSchema.safeParse({ field: 'priority', op: 'in', value: 'high' }).success,
    ).toBe(false);
    expect(
      ruleConditionSchema.safeParse({ field: 'category', op: 'eq', value: [uuid] }).success,
    ).toBe(false);
  });

  it('checks the value against the field', () => {
    expect(
      ruleConditionSchema.safeParse({ field: 'priority', op: 'eq', value: 'huge' }).success,
    ).toBe(false);
    expect(
      ruleConditionSchema.safeParse({ field: 'company', op: 'eq', value: 'acme' }).success,
    ).toBe(false);
    expect(ruleConditionSchema.safeParse({ field: 'company', op: 'eq', value: uuid }).success).toBe(
      true,
    );
  });
});

describe('createAssignmentRuleSchema', () => {
  const base = {
    name: 'Facturación',
    conditions: [{ field: 'subject', op: 'contains', value: 'factura' }],
  };

  it('fills the defaults', () => {
    const parsed = createAssignmentRuleSchema.parse({
      ...base,
      actions: [{ type: 'set_team', value: uuid }],
    });
    expect(parsed).toMatchObject({ isActive: true, matchMode: 'all', stopProcessing: true });
  });

  it('allows several tags but one action of every other type', () => {
    const tags = [
      { type: 'add_tag', value: uuid },
      { type: 'add_tag', value: uuid },
    ];
    expect(createAssignmentRuleSchema.safeParse({ ...base, actions: tags }).success).toBe(true);
    const teams = [
      { type: 'set_team', value: uuid },
      { type: 'set_team', value: uuid },
    ];
    expect(createAssignmentRuleSchema.safeParse({ ...base, actions: teams }).success).toBe(false);
  });
});

describe('business hours', () => {
  const nineToSix = { dayOfWeek: 1, startMinute: 540, endMinute: 1080 };

  it('finds overlapping slots of the same day only', () => {
    expect(findOverlappingSlot([nineToSix, { ...nineToSix, dayOfWeek: 2 }])).toBe(-1);
    expect(
      findOverlappingSlot([nineToSix, { dayOfWeek: 1, startMinute: 1000, endMinute: 1200 }]),
    ).toBe(1);
    expect(
      findOverlappingSlot([nineToSix, { dayOfWeek: 1, startMinute: 1080, endMinute: 1200 }]),
    ).toBe(-1);
  });

  it('validates the zone and the slot range', () => {
    const ok = { name: 'Oficina', timezone: 'America/Argentina/Buenos_Aires', slots: [nineToSix] };
    expect(saveBusinessHoursSchema.safeParse(ok).success).toBe(true);
    expect(saveBusinessHoursSchema.safeParse({ ...ok, timezone: 'Mars/Base' }).success).toBe(false);
    expect(
      saveBusinessHoursSchema.safeParse({ ...ok, slots: [{ ...nineToSix, endMinute: 500 }] })
        .success,
    ).toBe(false);
  });
});
