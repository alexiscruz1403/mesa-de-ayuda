import type { Db } from '../../db/prisma';
import type { LiveSockets } from '../../realtime/socket';
import type { PresenceService } from '../users/presence.service';
import { HOUR, MINUTE } from './clock';
import { CUSTOMERS } from './seed/companies.data';
import { STAFF } from './seed/organization.data';

/** Closing the tab without signing out frees the account after this long. */
const IDLE = 20 * MINUTE;
/** Unread notifications of the simulated staff do not pile up during the day. */
const NOTIFICATION_AGE = 2 * HOUR;

/** The administrator does not take part in the simulation, so nobody stops it by being one. */
const simulatedStaff = STAFF.filter((person) => person.role !== 'admin');

/** Tells the accounts that a person is using from the ones the demo can act for. */
export class DemoPresence {
  constructor(
    private readonly db: Db,
    private readonly presence: PresenceService,
    private readonly live: Pick<LiveSockets, 'isConnected'>,
  ) {}

  /** Ids of the seeded accounts with a person behind: signed in, and here or gone just now. */
  async inUse(now: Date): Promise<Set<string>> {
    const sessions = await this.db.refreshToken.findMany({
      where: {
        revokedAt: null,
        expiresAt: { gt: now },
        createdAt: { gt: new Date(now.getTime() - IDLE) },
      },
      select: { userId: true, customerId: true },
    });
    const ids = new Set(sessions.map((session) => (session.userId ?? session.customerId)!));
    for (const { id } of simulatedStaff) if (this.live.isConnected('staff', id)) ids.add(id);
    for (const { id } of CUSTOMERS) if (this.live.isConnected('customer', id)) ids.add(id);
    return ids;
  }

  /** The rest of the staff is at work: only agents who are online get tickets by themselves. */
  async keepOnline(inUse: ReadonlySet<string>, now: Date): Promise<void> {
    const free = simulatedStaff.map((person) => person.id).filter((id) => !inUse.has(id));
    const away = await this.db.user.findMany({
      where: { id: { in: free }, isActive: true, deletedAt: null, presence: { not: 'online' } },
      select: { id: true },
    });
    for (const { id } of away) await this.presence.set(id, 'online');
    await this.db.notification.updateMany({
      where: {
        userId: { in: free },
        readAt: null,
        createdAt: { lt: new Date(now.getTime() - NOTIFICATION_AGE) },
      },
      data: { readAt: now },
    });
  }
}
