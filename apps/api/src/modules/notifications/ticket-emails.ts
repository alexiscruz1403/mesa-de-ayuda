import type { Logger } from 'pino';
import type { Db } from '../../db/prisma';
import type { EventBus, TicketRef } from '../../lib/event-bus';
import type { Mailer } from '../../lib/mailer';
import { ticketCreatedEmail, ticketResolvedEmail } from '../../lib/mailer/templates';
import { getCompanyName, getGeneralSettings } from '../settings/settings.repository';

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
    private readonly options: {
      /** Link to choose a password, for customers who never had one (stage 7). */
      accessUrl?: (customerId: string) => Promise<string>;
      accessHours?: number;
      /** Answers to these emails become messages of the ticket when inbound email is on. */
      replyTo?: string;
    } = {},
  ) {}

  /** Subscribes to the domain events. Call once per bus. */
  register(): void {
    this.bus.on('ticket.created', async ({ ticket }) => {
      const row = await this.db.ticket.findUnique({
        where: { id: ticket.id },
        select: { channel: true, customer: { select: { passwordHash: true, deletedAt: true } } },
      });
      if (!row || row.customer.deletedAt) return;
      // Whoever wrote by email or chat has no password yet: the link lets them in.
      const accessUrl =
        row.customer.passwordHash === null
          ? await this.options.accessUrl?.(ticket.customerId)
          : undefined;
      await this.send(ticket, (base) =>
        ticketCreatedEmail({
          ...base,
          unverified: row.channel === 'chat',
          ...(accessUrl && { url: accessUrl, accessHours: this.options.accessHours }),
        }),
      );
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
    const sent = await this.mailer.send({
      to: customer.email,
      ...email,
      ...(this.options.replyTo && { replyTo: this.options.replyTo }),
    });
    if (!sent) this.logger?.warn({ ticketId: ticket.id }, 'Ticket email was not sent');
  }

  private async reopenDays(): Promise<number> {
    return (await getGeneralSettings(this.db)).reopenWindowDays;
  }
}
