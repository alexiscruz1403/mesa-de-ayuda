import {
  type CreateWidgetSessionInput,
  type WidgetConversation,
  type WidgetMessage,
  type WidgetSession,
  widgetSubject,
} from '@helpdesk/shared';
import type { Db } from '../../db/prisma';
import type { Actor } from '../../lib/actor';
import { AppError, ForbiddenError, UnauthorizedError } from '../../lib/errors';
import {
  type TokenConfig,
  type WidgetTokenPayload,
  signWidgetToken,
  verifyWidgetToken,
} from '../../lib/tokens';
import type { CustomersService } from '../customers/customers.service';
import type { MessagesService } from '../messages/messages.service';
import { getGeneralSettings } from '../settings/settings.repository';
import type { TicketsService } from '../tickets/tickets.service';

/** New conversations with one email in an hour, whatever the IP. */
const MAX_PER_EMAIL_AND_HOUR = 5;
const HOUR = 60 * 60_000;
const PAGE = 200;

/** The conversation of a token: a chat ticket that still belongs to an active customer. */
export function findWidgetTicket(db: Db, customerId: string, ticketId: string) {
  return db.ticket.findFirst({
    where: { id: ticketId, customerId, channel: 'chat', customer: { deletedAt: null } },
    select: {
      id: true,
      number: true,
      status: true,
      description: true,
      createdAt: true,
      customer: { select: { fullName: true } },
    },
  });
}

const firstName = (name: string | undefined) => name?.trim().split(/\s+/)[0] || null;

/**
 * Chat widget (stage 7). Nobody verified the email the visitor typed, so everything here assumes
 * it may belong to someone else: the token reaches a single conversation and the answers never
 * include what is stored about that customer.
 */
export class WidgetService {
  constructor(
    private readonly db: Db,
    private readonly config: TokenConfig,
    private readonly customers: CustomersService,
    private readonly tickets: TicketsService,
    private readonly messages: MessagesService,
  ) {}

  async start(input: CreateWidgetSessionInput): Promise<WidgetSession> {
    if (!(await getGeneralSettings(this.db)).widgetEnabled) {
      throw new ForbiddenError('El chat no está disponible en este momento', 'WIDGET_DISABLED');
    }
    const customer = await this.customers.findOrCreateByEmail({
      email: input.email,
      fullName: input.name,
    });
    if (!customer) {
      throw new ForbiddenError(
        'No pudimos iniciar el chat. Escribinos por otro medio.',
        'WIDGET_UNAVAILABLE',
      );
    }
    const recent = await this.db.ticket.count({
      where: {
        customerId: customer.id,
        channel: 'chat',
        createdAt: { gte: new Date(Date.now() - HOUR) },
      },
    });
    if (recent >= MAX_PER_EMAIL_AND_HOUR) {
      throw new AppError(
        429,
        'TOO_MANY_REQUESTS',
        'Ya abriste varias conversaciones. Esperá un rato y probá de nuevo.',
      );
    }
    const ticket = await this.tickets.createAsCustomer(
      actorOf(customer.id),
      { subject: widgetSubject(input.message), description: input.message },
      { channel: 'chat' },
    );
    const payload = { customerId: customer.id, ticketId: ticket.id };
    return {
      token: signWidgetToken(payload, this.config),
      ...(await this.conversation(payload)),
    };
  }

  /** The latest messages, oldest first. */
  async conversation(token: WidgetTokenPayload): Promise<WidgetConversation> {
    const ticket = await this.ticketOf(token);
    const rows = await this.db.message.findMany({
      where: {
        ticketId: ticket.id,
        isInternal: false,
      },
      select: {
        id: true,
        authorType: true,
        body: true,
        createdAt: true,
        authorUser: { select: { fullName: true } },
        _count: { select: { attachments: { where: { status: 'uploaded' } } } },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: PAGE,
    });
    const messages = rows.reverse().map((row): WidgetMessage => {
      const visitor = row.authorType === 'customer';
      return {
        id: row.id,
        author: visitor ? 'visitor' : 'agent',
        agentName: visitor ? null : firstName(row.authorUser?.fullName),
        body: row.body,
        attachmentCount: row._count.attachments,
        createdAt: row.createdAt.toISOString(),
      };
    });
    if (rows.length < PAGE) {
      // The first message of the visitor is the description of the ticket.
      messages.unshift({
        id: ticket.id,
        author: 'visitor',
        agentName: null,
        body: ticket.description,
        attachmentCount: 0,
        createdAt: ticket.createdAt.toISOString(),
      });
    }
    return { number: Number(ticket.number), status: ticket.status, messages };
  }

  async send(token: WidgetTokenPayload, body: string): Promise<WidgetMessage> {
    const ticket = await this.ticketOf(token);
    const message = await this.messages.send(actorOf(token.customerId), Number(ticket.number), {
      body,
      isInternal: false,
      attachmentIds: [],
    });
    return {
      id: message.id,
      author: 'visitor',
      agentName: null,
      body: message.body,
      attachmentCount: 0,
      createdAt: message.createdAt,
    };
  }

  verify(authorization: string | undefined): WidgetTokenPayload {
    const match = /^Bearer\s+(\S+)$/i.exec(authorization ?? '');
    return verifyWidgetToken(match?.[1] ?? '', this.config);
  }

  /** A demo reload or a removed customer leaves tokens without a conversation: 401 resets them. */
  private async ticketOf(token: WidgetTokenPayload) {
    const ticket = await findWidgetTicket(this.db, token.customerId, token.ticketId);
    if (!ticket) {
      throw new UnauthorizedError('La conversación ya no existe', 'INVALID_WIDGET_TOKEN');
    }
    return ticket;
  }
}

const actorOf = (customerId: string): Actor => ({
  id: customerId,
  kind: 'customer',
  role: 'customer',
});
