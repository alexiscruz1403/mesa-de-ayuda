import { describe, expect, it } from 'vitest';
import {
  compare,
  formatDay,
  formatDuration,
  formatScore,
  formatRate,
  localToday,
  rateTone,
  rollingRate,
} from './format';

describe('dashboard formatting', () => {
  it('formats mean durations at a readable scale', () => {
    expect(formatDuration(null)).toBe('—');
    expect(formatDuration(42.4)).toBe('42 min');
    expect(formatDuration(200)).toBe('3 h 20 min');
    expect(formatDuration(120)).toBe('2 h');
    expect(formatDuration(3 * 1440 + 5 * 60)).toBe('3 d 5 h');
  });

  it('formats rates with one decimal', () => {
    expect(formatRate(0.9123)).toBe('91,2 %');
    expect(formatRate(null)).toBe('—');
  });

  it('compares counts and durations in percent, rates in points', () => {
    expect(compare(120, 100, 'count', 'up')).toEqual({
      direction: 'up',
      text: '+20 %',
      tone: 'good',
    });
    expect(compare(90, 120, 'duration', 'down')).toEqual({
      direction: 'down',
      text: '−25 %',
      tone: 'good',
    });
    expect(compare(0.88, 0.9, 'rate', 'up')).toEqual({
      direction: 'down',
      text: '−2 pp',
      tone: 'bad',
    });
    expect(compare(50, 40, 'count', 'neutral')?.tone).toBe('neutral');
    expect(compare(5, 0, 'count', 'up')).toBeNull();
    expect(compare(null, 3, 'duration', 'down')).toBeNull();
    expect(compare(10, 10, 'count', 'up')).toEqual({
      direction: 'flat',
      text: '0 %',
      tone: 'neutral',
    });
  });

  it('labels days and knows today in local time', () => {
    expect(formatDay('2026-12-21')).toBe('21 dic');
    expect(localToday(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05');
  });

  it('colors SLA rates against the goal', () => {
    expect(rateTone(0.95)).toBe('ok');
    expect(rateTone(0.9)).toBe('ok');
    expect(rateTone(0.85)).toBe('warn');
    expect(rateTone(0.7)).toBe('bad');
    expect(rateTone(null)).toBeNull();
  });

  it('rolls the SLA rate over a window of days', () => {
    const days = [
      { slaMet: 1, slaBreached: 0 },
      { slaMet: 0, slaBreached: 1 },
      { slaMet: 0, slaBreached: 0 },
      { slaMet: 2, slaBreached: 0 },
    ];
    expect(rollingRate(days, 1)).toEqual([1, 0, null, 1]);
    expect(rollingRate(days, 2)).toEqual([1, 0.5, 0, 1]);
    expect(rollingRate([{ slaMet: 0, slaBreached: 0 }], 7)).toEqual([null]);
  });
});

describe('scores', () => {
  it('formats the CSAT average out of five', () => {
    expect(formatScore(4.26)).toBe('4,3 / 5');
    expect(formatScore(4)).toBe('4,0 / 5');
    expect(formatScore(null)).toBe('—');
  });

  it('compares scores in points', () => {
    expect(compare(4.5, 4.2, 'score', 'up')).toEqual({
      direction: 'up',
      text: '+0,3 pts',
      tone: 'good',
    });
  });
});
