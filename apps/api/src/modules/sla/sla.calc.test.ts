import { describe, expect, it } from 'vitest';
import {
  type PolicyLike,
  type SlaTicket,
  dueDates,
  onCreate,
  onFirstResponse,
  onPolicyChange,
  onStatusChange,
} from './sla.calc';

const t0 = new Date('2025-01-06T12:00:00Z');
const at = (minutes: number) => new Date(t0.getTime() + minutes * 60_000);

/** 24/7 policy: 60 min to answer, 240 min to resolve. */
const policy: PolicyLike = {
  id: 'p-high',
  firstResponseMinutes: 60,
  resolutionMinutes: 240,
  calendar: null,
};

function ticket(overrides: Partial<SlaTicket> = {}): SlaTicket {
  return {
    createdAt: t0,
    status: 'open',
    slaPolicyId: policy.id,
    ...dueDates(t0, policy, 0),
    firstRespondedAt: null,
    slaPausedAt: null,
    slaPausedMinutes: 0,
    slaFirstResponseState: 'ok',
    slaResolutionState: 'ok',
    ...overrides,
  };
}

describe('onCreate', () => {
  it('sets both due dates and the 80 % warnings', () => {
    expect(onCreate(t0, policy)).toEqual({
      slaPolicyId: 'p-high',
      firstResponseDueAt: at(60),
      firstResponseWarnAt: at(48),
      resolutionDueAt: at(240),
      resolutionWarnAt: at(192),
    });
  });

  it('leaves the ticket without SLA when no policy applies', () => {
    expect(onCreate(t0, null)).toMatchObject({ slaPolicyId: null, resolutionDueAt: null });
  });
});

describe('onStatusChange', () => {
  it('stops the clock when waiting for the customer', () => {
    expect(onStatusChange(ticket(), 'pending', at(30), policy)).toEqual({ slaPausedAt: at(30) });
  });

  it('pushes the due dates by the paused time when it resumes', () => {
    const paused = ticket({ status: 'pending', slaPausedAt: at(30) });
    expect(onStatusChange(paused, 'open', at(90), policy)).toMatchObject({
      slaPausedAt: null,
      slaPausedMinutes: 60,
      resolutionDueAt: at(300),
      resolutionWarnAt: at(252),
      firstResponseDueAt: at(120),
    });
  });

  it('keeps counting the pauses already taken', () => {
    const paused = ticket({ status: 'on_hold', slaPausedAt: at(100), slaPausedMinutes: 20 });
    expect(onStatusChange(paused, 'open', at(110), policy)).toMatchObject({
      slaPausedMinutes: 30,
      resolutionDueAt: at(270),
    });
  });

  it('does nothing between two paused statuses', () => {
    const paused = ticket({ status: 'pending', slaPausedAt: at(30) });
    expect(onStatusChange(paused, 'on_hold', at(60), policy)).toEqual({});
  });

  it('marks the resolution met when resolved in time, and pauses', () => {
    expect(onStatusChange(ticket(), 'resolved', at(200), policy)).toEqual({
      slaResolutionState: 'met',
      slaPausedAt: at(200),
    });
  });

  it('keeps a breach when resolved late', () => {
    const late = onStatusChange(ticket(), 'resolved', at(300), policy);
    expect(late.slaResolutionState).toBe('breached');
    const breached = ticket({ slaResolutionState: 'breached' });
    expect(onStatusChange(breached, 'resolved', at(10), policy).slaResolutionState).toBe(
      'breached',
    );
  });

  it('reopens with the resolved time added and the resolution in progress again', () => {
    const resolved = ticket({
      status: 'resolved',
      slaPausedAt: at(100),
      slaResolutionState: 'met',
      firstRespondedAt: at(10),
      slaFirstResponseState: 'met',
    });
    const patch = onStatusChange(resolved, 'open', at(1000), policy);
    expect(patch).toMatchObject({
      slaPausedMinutes: 900,
      resolutionDueAt: at(1140),
      slaResolutionState: 'ok',
    });
    expect(patch.slaFirstResponseState).toBeUndefined();
  });

  it('keeps a warning earned before the pause: the running time does not go back', () => {
    // 195 of 240 minutes ran before the pause (more than 80 %).
    const warned = ticket({
      status: 'pending',
      slaPausedAt: at(195),
      slaResolutionState: 'warning',
    });
    expect(onStatusChange(warned, 'open', at(400), policy).slaResolutionState).toBe('warning');
  });

  it('moves no dates when the policy was deleted', () => {
    const paused = ticket({ status: 'pending', slaPausedAt: at(30), slaPolicyId: null });
    const patch = onStatusChange(paused, 'open', at(90), null);
    expect(patch).toEqual({ slaPausedAt: null, slaPausedMinutes: 60 });
  });
});

describe('onPolicyChange', () => {
  const urgent: PolicyLike = {
    ...policy,
    id: 'p-urgent',
    firstResponseMinutes: 30,
    resolutionMinutes: 120,
  };

  it('recomputes the dates from the creation', () => {
    expect(onPolicyChange(ticket(), urgent, at(10))).toMatchObject({
      slaPolicyId: 'p-urgent',
      firstResponseDueAt: at(30),
      resolutionDueAt: at(120),
    });
  });

  it('never raises the state: the job does, with its alert', () => {
    const patch = onPolicyChange(ticket(), urgent, at(200));
    expect(patch.slaResolutionState).toBe('ok');
  });

  it('lowers the state when the new policy gives more time', () => {
    const relaxed: PolicyLike = { ...policy, id: 'p-low', resolutionMinutes: 2000 };
    const breached = ticket({ slaResolutionState: 'breached' });
    expect(onPolicyChange(breached, relaxed, at(300)).slaResolutionState).toBe('ok');
  });

  it('keeps an answered first response as it was', () => {
    const answered = ticket({ firstRespondedAt: at(5), slaFirstResponseState: 'met' });
    expect(onPolicyChange(answered, urgent, at(10)).slaFirstResponseState).toBeUndefined();
  });

  it('removes the SLA when the new priority has no policy', () => {
    expect(onPolicyChange(ticket({ slaResolutionState: 'warning' }), null, at(10))).toMatchObject({
      slaPolicyId: null,
      resolutionDueAt: null,
      slaResolutionState: 'ok',
    });
  });
});

describe('onFirstResponse', () => {
  it('is met when the agent answers in time', () => {
    expect(onFirstResponse(ticket(), at(59))).toEqual({
      firstRespondedAt: at(59),
      slaFirstResponseState: 'met',
    });
  });

  it('is breached when the answer comes late', () => {
    expect(onFirstResponse(ticket(), at(61)).slaFirstResponseState).toBe('breached');
  });

  it('only counts the first answer', () => {
    expect(onFirstResponse(ticket({ firstRespondedAt: at(5) }), at(10))).toEqual({});
  });

  it('records the answer on tickets without SLA', () => {
    const none = ticket({ firstResponseDueAt: null, firstResponseWarnAt: null });
    expect(onFirstResponse(none, at(5))).toEqual({ firstRespondedAt: at(5) });
  });
});
