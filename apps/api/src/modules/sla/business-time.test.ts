import { describe, expect, it } from 'vitest';
import { type Calendar, addBusinessMinutes, businessMinutesBetween } from './business-time';

const H = 60;
const weekdays = [1, 2, 3, 4, 5];

/** Monday to Friday, 9 to 18, Buenos Aires (UTC-3, no DST). 2025-01-06 is a Monday. */
const office: Calendar = {
  timezone: 'America/Argentina/Buenos_Aires',
  slots: weekdays.map((dayOfWeek) => ({ dayOfWeek, startMinute: 9 * H, endMinute: 18 * H })),
};

/** Buenos Aires local time as an instant. */
const ba = (iso: string) => new Date(`${iso}-03:00`);

describe('addBusinessMinutes', () => {
  it('adds inside the same slot', () => {
    expect(addBusinessMinutes(ba('2025-01-06T10:00'), 60, office)).toEqual(ba('2025-01-06T11:00'));
  });

  it('ends exactly at closing time', () => {
    expect(addBusinessMinutes(ba('2025-01-06T17:00'), 60, office)).toEqual(ba('2025-01-06T18:00'));
  });

  it('continues the next working day after closing', () => {
    expect(addBusinessMinutes(ba('2025-01-06T17:30'), 60, office)).toEqual(ba('2025-01-07T09:30'));
  });

  it('skips the weekend', () => {
    expect(addBusinessMinutes(ba('2025-01-10T17:00'), 120, office)).toEqual(ba('2025-01-13T10:00'));
  });

  it('waits for the opening when it starts outside the calendar', () => {
    expect(addBusinessMinutes(ba('2025-01-06T07:00'), 30, office)).toEqual(ba('2025-01-06T09:30'));
    expect(addBusinessMinutes(ba('2025-01-11T12:00'), 30, office)).toEqual(ba('2025-01-13T09:30'));
    expect(addBusinessMinutes(ba('2025-01-06T20:00'), 30, office)).toEqual(ba('2025-01-07T09:30'));
  });

  it('jumps the lunch gap between two slots of the same day', () => {
    const split: Calendar = {
      timezone: office.timezone,
      slots: [
        { dayOfWeek: 1, startMinute: 9 * H, endMinute: 13 * H },
        { dayOfWeek: 1, startMinute: 14 * H, endMinute: 18 * H },
      ],
    };
    expect(addBusinessMinutes(ba('2025-01-06T12:30'), 60, split)).toEqual(ba('2025-01-06T14:30'));
  });

  it('crosses midnight with a late shift split in two slots', () => {
    const night: Calendar = {
      timezone: office.timezone,
      slots: [
        { dayOfWeek: 1, startMinute: 22 * H, endMinute: 24 * H },
        { dayOfWeek: 2, startMinute: 0, endMinute: 2 * H },
      ],
    };
    expect(addBusinessMinutes(ba('2025-01-06T23:00'), 120, night)).toEqual(ba('2025-01-07T01:00'));
  });

  it('adds several weeks', () => {
    // 9 h a day, 5 days: 45 h a week. Two weeks from Monday 9:00 → Monday 9:00 two weeks later
    // ends at Friday 18:00 of the second week.
    expect(addBusinessMinutes(ba('2025-01-06T09:00'), 90 * H, office)).toEqual(
      ba('2025-01-17T18:00'),
    );
  });

  it('follows DST changes of the zone (America/New_York, 2025-03-09)', () => {
    const ny: Calendar = {
      timezone: 'America/New_York',
      slots: weekdays.map((dayOfWeek) => ({ dayOfWeek, startMinute: 9 * H, endMinute: 17 * H })),
    };
    // Friday 16:00 EST + 2 h → Monday 10:00 EDT (UTC-4 after the change).
    expect(addBusinessMinutes(new Date('2025-03-07T16:00-05:00'), 120, ny)).toEqual(
      new Date('2025-03-10T10:00-04:00'),
    );
    // Round the clock: the Sunday of the change lasts 23 h of real time.
    const always: Calendar = {
      timezone: 'America/New_York',
      slots: [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
        dayOfWeek,
        startMinute: 0,
        endMinute: 24 * H,
      })),
    };
    expect(addBusinessMinutes(new Date('2025-03-08T12:00-05:00'), 24 * H, always)).toEqual(
      new Date('2025-03-09T13:00-04:00'),
    );
  });

  it('returns the start for zero minutes', () => {
    expect(addBusinessMinutes(ba('2025-01-11T12:00'), 0, office)).toEqual(ba('2025-01-11T12:00'));
  });

  it('runs 24/7 without a calendar or with an empty one', () => {
    const start = ba('2025-01-11T12:00');
    expect(addBusinessMinutes(start, 90, null)).toEqual(ba('2025-01-11T13:30'));
    expect(addBusinessMinutes(start, 90, { timezone: 'UTC', slots: [] })).toEqual(
      ba('2025-01-11T13:30'),
    );
  });

  it('accepts fractions of a minute (80 % of a policy)', () => {
    expect(addBusinessMinutes(ba('2025-01-06T10:00'), 0.5, office)).toEqual(
      new Date(ba('2025-01-06T10:00').getTime() + 30_000),
    );
  });
});

describe('businessMinutesBetween', () => {
  it('counts only working time', () => {
    expect(businessMinutesBetween(ba('2025-01-10T17:00'), ba('2025-01-13T10:00'), office)).toBe(
      120,
    );
    expect(businessMinutesBetween(ba('2025-01-11T08:00'), ba('2025-01-12T20:00'), office)).toBe(0);
  });

  it('is zero when the end is not after the start', () => {
    expect(businessMinutesBetween(ba('2025-01-06T12:00'), ba('2025-01-06T11:00'), office)).toBe(0);
  });

  it('is wall time without a calendar', () => {
    expect(businessMinutesBetween(ba('2025-01-11T12:00'), ba('2025-01-11T14:15'), null)).toBe(135);
  });

  it('undoes addBusinessMinutes', () => {
    const starts = ['2025-01-06T07:00', '2025-01-06T17:59', '2025-01-10T16:00', '2025-01-12T03:00'];
    for (const start of starts) {
      for (const minutes of [1, 45, 9 * H, 1000, 5000]) {
        const end = addBusinessMinutes(ba(start), minutes, office);
        expect(businessMinutesBetween(ba(start), end, office)).toBe(minutes);
      }
    }
  });
});

describe('holidays', () => {
  /** Tuesday 2025-01-07 and Wednesday 2025-01-08 off. */
  const withHolidays: Calendar = { ...office, holidays: new Set(['2025-01-07', '2025-01-08']) };

  it('skips a holiday in the middle of the count', () => {
    expect(addBusinessMinutes(ba('2025-01-06T17:00'), 120, withHolidays)).toEqual(
      ba('2025-01-09T10:00'),
    );
  });

  it('waits until the next working day when it starts on a holiday', () => {
    expect(addBusinessMinutes(ba('2025-01-07T10:00'), 30, withHolidays)).toEqual(
      ba('2025-01-09T09:30'),
    );
  });

  it('joins a holiday with the weekend', () => {
    const friday: Calendar = { ...office, holidays: new Set(['2025-01-10']) };
    expect(addBusinessMinutes(ba('2025-01-09T17:00'), 120, friday)).toEqual(ba('2025-01-13T10:00'));
  });

  it('uses the local date of the zone, not UTC', () => {
    // 2025-01-07T22:00 in Buenos Aires is already the 8th in UTC: the 7th still counts as a holiday.
    const tuesday: Calendar = {
      timezone: office.timezone,
      slots: [{ dayOfWeek: 2, startMinute: 20 * H, endMinute: 24 * H }],
      holidays: new Set(['2025-01-07']),
    };
    expect(addBusinessMinutes(ba('2025-01-07T21:00'), 60, tuesday)).toEqual(ba('2025-01-14T21:00'));
  });

  it('counts no business time on holidays', () => {
    expect(
      businessMinutesBetween(ba('2025-01-06T17:00'), ba('2025-01-09T10:00'), withHolidays),
    ).toBe(120);
  });
});
