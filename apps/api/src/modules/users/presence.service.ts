import type { PresenceStatus } from '@helpdesk/shared';
import type { Db } from '../../db/prisma';
import type { EventBus } from '../../lib/event-bus';

/** RF-24: stores a staff member's presence and announces the change to the rest of the staff. */
export class PresenceService {
  constructor(
    private readonly db: Db,
    private readonly bus: EventBus,
  ) {}

  async current(userId: string): Promise<PresenceStatus | null> {
    const row = await this.db.user.findUnique({
      where: { id: userId },
      select: { presence: true },
    });
    return row?.presence ?? null;
  }

  async set(userId: string, presence: PresenceStatus): Promise<void> {
    const before = await this.current(userId);
    await this.db.user.update({
      where: { id: userId },
      data: { presence, lastSeenAt: new Date() },
    });
    if (before !== presence) await this.bus.emit('presence.changed', { userId, presence });
  }
}
