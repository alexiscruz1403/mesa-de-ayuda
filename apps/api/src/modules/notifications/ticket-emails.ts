import { DEFAULT_REOPEN_WINDOW_DAYS } from '@helpdesk/shared';
import type { Logger } from 'pino';
import type { Db } from '../../db/prisma';
import type { EventBus, TicketRef } from '../../lib/event-bus';
import type { Mailer } from '../../lib/mailer';
import { ticketCreatedEmail, ticketResolvedEmail } from '../../lib/mailer/templates';
import { getCompanyName } from '../settings/settings.repository';

/**
 * Transactional emails to the customer (RF-50): the ticket was received and it was resolved.
 * Replies are not emailed (a long conversation would flood the inbox): the portal and the in-app
 * notifications cover them. Sending never fails the request that caused it.
 */
export class TicketEmails {
  constructor(
    private readonly db: Db,
    private readonly bus: EventBus,
    private readonly mailer: Mailer,
    private readonly appUrl: string,
    private readonly logger?: Logger,
  ) {}

  /** Subscribes to the domain events. Call once per bus. */
  register(): void {
    this.bus.on('ticket.created', async ({ ticket }) => {
      await this.send(ticket, (base) => ticketCreatedEmail(base));
    });
    this.bus.on('ticket.resolved', async ({ ticket, actor }) => {
      // The customer closed it themselves: they already know.
      if (actor?.kind === 'customer') return;
      const reopenDays = await this.reopenDays();
      await this.send(ticket, (base) => ticketResolvedEmail({ ...base, reopenDays }));
    });
  }

  private async send(
    ticket: TicketRef,
    build: (base: {
      company: string;
      name: string;
      number: number;
      subject: string;
      url: string;
    }) => { subject: string; html: string; text: string },
  ): Promise<void> {
    const customer = await this.db.customer.findFirst({
      where: { id: ticket.customerId, deletedAt: null },
      select: { email: true, fullName: true },
    });
    if (!customer?.email) return;
    const email = build({
      company: await getCompanyName(this.db),
      name: customer.fullName,
      number: ticket.number,
      subject: ticket.subject,
      url: `${this.appUrl}/portal/tickets/${ticket.number}`,
    });
    const sent = await this.mailer.send({ to: customer.email, ...email });
    if (!sent) this.logger?.warn({ ticketId: ticket.id }, 'Ticket email was not sent');
  }

  private async reopenDays(): Promise<number> {
    const row = await this.db.setting.findUnique({ where: { key: 'reopen_window_days' } });
    return typeof row?.value === 'number' && row.value >= 0
      ? row.value
      : DEFAULT_REOPEN_WINDOW_DAYS;
  }
}
