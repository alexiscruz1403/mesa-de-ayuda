import { PRESENCE_OFFLINE_DELAY_MS } from '@helpdesk/shared';
import type { PresenceService } from '../modules/users/presence.service';

/**
 * Presence from connected sockets (RF-24, SPEC §5.4): the first tab of an offline agent turns them
 * online; when the last one closes they go offline after a grace delay (a reload does not flicker).
 */
export class PresenceTracker {
  private readonly sockets = new Map<string, number>();
  private readonly timers = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly presence: PresenceService,
    private readonly offlineDelayMs = PRESENCE_OFFLINE_DELAY_MS,
  ) {}

  async connected(userId: string): Promise<void> {
    const count = (this.sockets.get(userId) ?? 0) + 1;
    this.sockets.set(userId, count);
    const timer = this.timers.get(userId);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(userId);
    }
    if (count === 1 && (await this.presence.current(userId)) === 'offline') {
      await this.presence.set(userId, 'online');
    }
  }

  disconnected(userId: string, onError: (error: unknown) => void): void {
    const count = Math.max(0, (this.sockets.get(userId) ?? 0) - 1);
    if (count > 0) {
      this.sockets.set(userId, count);
      return;
    }
    this.sockets.delete(userId);
    const timer = setTimeout(() => {
      this.timers.delete(userId);
      if (this.sockets.has(userId)) return;
      this.presence.set(userId, 'offline').catch(onError);
    }, this.offlineDelayMs);
    timer.unref();
    this.timers.set(userId, timer);
  }

  isConnected(userId: string): boolean {
    return this.sockets.has(userId);
  }

  stop(): void {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }
}
