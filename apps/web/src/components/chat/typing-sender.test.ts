import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TypingSender } from './typing-sender';

describe('TypingSender', () => {
  let events: string[];
  let sender: TypingSender;

  beforeEach(() => {
    vi.useFakeTimers();
    events = [];
    sender = new TypingSender((event) => events.push(event));
  });
  afterEach(() => vi.useRealTimers());

  /** One keystroke every `every` ms for `total` ms. */
  function type(total: number, every = 200) {
    for (let t = 0; t < total; t += every) {
      sender.touch();
      vi.advanceTimersByTime(every);
    }
  }

  it('repeats typing:start while the person keeps writing', () => {
    type(10_000);
    const starts = events.filter((e) => e === 'typing:start').length;
    expect(starts).toBeGreaterThanOrEqual(5);
    expect(events).not.toContain('typing:stop');
  });

  it('keeps the signal through a short pause', () => {
    type(1000);
    vi.advanceTimersByTime(1000);
    type(1000);
    expect(events).not.toContain('typing:stop');
  });

  it('stops after 3 s of silence and starts again on the next keystroke', () => {
    type(1000);
    vi.advanceTimersByTime(3000);
    expect(events.at(-1)).toBe('typing:stop');
    sender.touch();
    expect(events.at(-1)).toBe('typing:start');
  });

  it('sends typing:stop only once, and only after a start', () => {
    sender.stop();
    expect(events).toEqual([]);
    sender.touch();
    sender.stop();
    sender.stop();
    expect(events).toEqual(['typing:start', 'typing:stop']);
  });
});
