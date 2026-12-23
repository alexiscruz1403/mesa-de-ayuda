import { createHmac, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type InboundContent,
  type InboundFile,
  type InboundMail,
  ResendInboundMail,
  type WebhookHeaders,
} from '../src/lib/inbound-mail';
import type { InboundService } from '../src/modules/inbound/inbound.service';
import { FakeStorage, createCustomer, createTicket, db, resetDb, testApp } from './helpers';

const ADDRESS = 'ayuda@inbound.test';
const KEY = Buffer.from('test-webhook-signing-key-0123456').toString('base64');
const real = new ResendInboundMail('re_test', `whsec_${KEY}`);

/** Real signature check, with the content of the emails in memory. */
class FakeInboundMail implements InboundMail {
  emails = new Map<string, Partial<InboundContent> & { files?: InboundFile[] }>();
  failures = 0;
  verify(payload: string, headers: WebhookHeaders) {
    return real.verify(payload, headers);
  }
  async content(id: string): Promise<InboundContent> {
    if (this.failures > 0) {
      this.failures--;
      throw new Error('Resend is down');
    }
    const email = this.emails.get(id)!;
    return {
      from: 'Ana Pérez <ana@acme.com>',
      recipients: [ADDRESS],
      subject: 'No puedo entrar',
      text: 'Me dice que la contraseña es incorrecta.',
      html: null,
      messageId: `<${id}@mail.acme.com>`,
      headers: {},
      dmarc: 'pass',
      hasFiles: !!email.files?.length,
      ...email,
    };
  }
  async files(id: string) {
    return this.emails.get(id)!.files ?? [];
  }
}

const mail = new FakeInboundMail();
const storage = new FakeStorage();
let service!: InboundService;
const app = testApp({
  inboundMail: mail,
  storage,
  onServices: (services) => {
    service = services.inbound!;
  },
});

beforeEach(async () => {
  await resetDb();
  mail.emails.clear();
  mail.failures = 0;
  storage.objects.clear();
  app.mailer.sent.length = 0;
});
afterAll(async () => {
  await db.$disconnect();
});

function post(id: string, options: { signature?: string; type?: string } = {}) {
  const payload = JSON.stringify({
    type: options.type ?? 'email.received',
    created_at: new Date().toISOString(),
    data: { email_id: id, from: 'ana@acme.com', subject: 'x', message_id: `<${id}@mail>` },
  });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature =
    options.signature ??
    `v1,${createHmac('sha256', Buffer.from(KEY, 'base64')).update(`msg_1.${timestamp}.${payload}`).digest('base64')}`;
  return request(app)
    .post('/api/v1/webhooks/resend')
    .set({
      'Content-Type': 'application/json',
      'svix-id': 'msg_1',
      'svix-timestamp': timestamp,
      'svix-signature': signature,
    })
    .send(payload);
}

/** Receives an email and waits until it was processed. */
async function receive(email: Partial<InboundContent> & { files?: InboundFile[] } = {}) {
  const id = randomUUID();
  mail.emails.set(id, email);
  await post(id).expect(200);
  return vi.waitFor(async () => {
    const row = await db.inboundEmail.findUniqueOrThrow({ where: { providerId: id } });
    if (['pending', 'processing'].includes(row.status) && !row.error) throw new Error('waiting');
    return row;
  });
}

const file = (fileName: string, mimeType: string, size = 5, inline = false): InboundFile => ({
  fileName,
  mimeType,
  size,
  inline,
  download: async () => new Uint8Array(size),
});

describe('webhook', () => {
  it('refuses a wrong signature and stores nothing', async () => {
    const res = await post(randomUUID(), { signature: 'v1,bm90LXZhbGlk' }).expect(401);
    expect(res.body.error.code).toBe('INVALID_SIGNATURE');
    expect(await db.inboundEmail.count()).toBe(0);
  });

  it('ignores other events and repeated ones', async () => {
    await post(randomUUID(), { type: 'email.delivered' }).expect(200);
    expect(await db.inboundEmail.count()).toBe(0);
    const row = await receive();
    await post(row.providerId).expect(200);
    await service.process(row.id);
    expect(await db.ticket.count()).toBe(1);
  });

  it('does not exist when inbound email is not configured', async () => {
    await request(testApp()).post('/api/v1/webhooks/resend').send({}).expect(404);
  });
});

describe('new tickets', () => {
  it('creates the customer, links the company and sends the access link', async () => {
    const company = await db.company.create({ data: { name: 'Acme', domain: 'acme.com' } });
    const row = await receive();
    expect(row.status).toBe('processed');
    const ticket = await db.ticket.findUniqueOrThrow({
      where: { id: row.ticketId! },
      include: { customer: true },
    });
    expect(ticket).toMatchObject({
      channel: 'email',
      subject: 'No puedo entrar',
      description: 'Me dice que la contraseña es incorrecta.',
      customer: { email: 'ana@acme.com', fullName: 'Ana Pérez', companyId: company.id },
    });
    // The email goes out after the transaction that closes the row.
    const email = await vi.waitFor(() => {
      const sent = app.mailer.lastTo('ana@acme.com');
      if (!sent) throw new Error('waiting');
      return sent;
    });
    expect(email.text).toContain('/reset-password?token=');
    expect(email.replyTo).toBe(ADDRESS);
  });

  it('keeps allowed files and mentions the rest', async () => {
    const row = await receive({
      files: [
        file('captura.png', 'image/png'),
        file('logo.png', 'image/png', 900, true),
        file('virus.exe', 'application/x-msdownload'),
      ],
    });
    const ticket = await db.ticket.findUniqueOrThrow({
      where: { id: row.ticketId! },
      include: { attachments: true },
    });
    expect(ticket.attachments).toEqual([
      expect.objectContaining({
        fileName: 'captura.png',
        status: 'uploaded',
        messageId: expect.any(String),
      }),
    ]);
    expect(ticket.attachments[0]!.storageKey).toMatch(
      new RegExp(`^soporte/dev/attachments/${ticket.id}/`),
    );
    expect(storage.objects.size).toBe(1);
    expect(ticket.description).toContain('virus.exe (tipo no permitido)');
    expect(ticket.description).not.toContain('logo.png');
  });

  it('retries after a failure without duplicating the ticket', async () => {
    mail.failures = 1;
    const row = await receive();
    expect(row).toMatchObject({ status: 'pending', attempts: 1, error: 'Resend is down' });
    expect(await service.processPending()).toBe(0);
    await db.inboundEmail.update({ where: { id: row.id }, data: { nextAttemptAt: new Date(0) } });
    expect(await service.processPending()).toBe(1);
    expect(await db.inboundEmail.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({
      status: 'processed',
      error: null,
    });
    expect(await db.ticket.count()).toBe(1);
  });

  it('gives up after five attempts', async () => {
    mail.failures = 99;
    const row = await receive();
    for (let i = 0; i < 6; i++) {
      await db.inboundEmail.update({ where: { id: row.id }, data: { nextAttemptAt: new Date(0) } });
      await service.processPending();
    }
    expect(await db.inboundEmail.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({
      status: 'failed',
      attempts: 5,
    });
  });
});

describe('threads', () => {
  it('adds the reply to the ticket, without the quoted text', async () => {
    const first = await receive();
    const second = await receive({
      subject: 'Re: otra cosa',
      headers: { 'in-reply-to': `<${first.providerId}@mail.acme.com>` },
      text: 'Sigue igual.\n\nEl lun, 21 dic 2026 a las 10:02, Soporte (<a@b.com>) escribió:\n> Hola',
      files: [file('error.txt', 'text/plain')],
    });
    expect(second.ticketId).toBe(first.ticketId);
    const messages = await db.message.findMany({
      where: { ticketId: first.ticketId! },
      include: { attachments: true },
    });
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      body: 'Sigue igual.',
      authorType: 'customer',
      attachments: [{ fileName: 'error.txt' }],
    });
  });

  it('follows the number in the subject only for its own customer', async () => {
    const victim = await createCustomer({ email: 'otra@empresa.com' });
    const foreign = await createTicket({ customerId: victim.id });
    const intruder = await receive({ subject: `Re: consulta #${foreign.number}` });
    expect(intruder.ticketId).not.toBe(foreign.id);
    expect(await db.message.count({ where: { ticketId: foreign.id } })).toBe(0);

    const owner = await receive({
      from: 'otra@empresa.com',
      subject: `Re: Recibimos tu consulta #${foreign.number}`,
    });
    expect(owner.ticketId).toBe(foreign.id);
  });

  it('opens a new ticket when the old one is closed or cannot be reopened', async () => {
    const customer = await createCustomer({ email: 'ana@acme.com' });
    const closed = await createTicket({ customerId: customer.id, status: 'closed' });
    const old = await createTicket({
      customerId: customer.id,
      status: 'resolved',
      resolvedAt: new Date(Date.now() - 30 * 86_400_000),
    });
    for (const ticket of [closed, old]) {
      const row = await receive({
        subject: `Re: consulta #${ticket.number}`,
        files: [file('a.txt', 'text/plain')],
      });
      expect(row.status).toBe('processed');
      expect(row.ticketId).not.toBe(ticket.id);
      expect(await db.attachment.count({ where: { ticketId: ticket.id } })).toBe(0);
    }
  });
});

describe('discarded emails', () => {
  it.each([
    ['other_recipient', { recipients: ['ventas@inbound.test'] }],
    ['own_address', { from: 'Mesa de ayuda <soporte@demo.mesadeayuda>' }],
    ['automatic', { headers: { 'auto-submitted': 'auto-replied' } }],
    ['dmarc_failed', { dmarc: 'fail' }],
    ['invalid_sender', { from: 'nadie' }],
  ])('%s', async (reason, email) => {
    expect(await receive(email)).toMatchObject({ status: 'discarded', error: reason });
    expect(await db.ticket.count()).toBe(0);
    expect(await db.customer.count()).toBe(0);
    expect(app.mailer.sent).toHaveLength(0);
  });

  it('removed customers and floods', async () => {
    const removed = await createCustomer({ email: 'baja@acme.com' });
    await db.customer.update({ where: { id: removed.id }, data: { deletedAt: new Date() } });
    expect(await receive({ from: 'baja@acme.com' })).toMatchObject({ error: 'removed_customer' });

    await db.inboundEmail.createMany({
      data: Array.from({ length: 10 }, (_, i) => ({
        providerId: `old-${i}`,
        fromEmail: 'ana@acme.com',
        status: 'processed',
      })),
    });
    expect(await receive()).toMatchObject({ error: 'too_many' });
  });
});
