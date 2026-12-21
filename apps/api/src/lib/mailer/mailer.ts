import type { Logger } from 'pino';
import { Resend } from 'resend';

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Where an answer goes, when it is not the sender (tickets by email, stage 7). */
  replyTo?: string;
}

/** Sends transactional emails (RF-50). Implementations never throw: callers check the result. */
export interface Mailer {
  readonly kind: 'resend' | 'log' | 'memory';
  send(message: EmailMessage): Promise<boolean>;
}

/** Real delivery through Resend. A failed send is logged and reported as false. */
export class ResendMailer implements Mailer {
  readonly kind = 'resend';
  private readonly client: Resend;

  constructor(
    apiKey: string,
    private readonly from: string,
    private readonly logger: Logger,
  ) {
    this.client = new Resend(apiKey);
  }

  async send(message: EmailMessage): Promise<boolean> {
    try {
      const { data, error } = await this.client.emails.send({ from: this.from, ...message });
      if (error) {
        this.logger.error({ error, subject: message.subject }, 'Resend rejected the email');
        return false;
      }
      this.logger.info({ emailId: data?.id, subject: message.subject }, 'Email sent');
      return true;
    } catch (error) {
      this.logger.error({ err: error, subject: message.subject }, 'Email could not be sent');
      return false;
    }
  }
}

/** Development without RESEND_API_KEY: the email (with its links) goes to the API log. */
export class LogMailer implements Mailer {
  readonly kind = 'log';
  constructor(private readonly logger: Logger) {}

  async send(message: EmailMessage): Promise<boolean> {
    this.logger.info(
      { to: message.to, subject: message.subject, text: message.text },
      'Email not sent (RESEND_API_KEY is empty): logged instead',
    );
    return true;
  }
}

/** Tests: keeps the emails in memory to read their links. */
export class MemoryMailer implements Mailer {
  readonly kind = 'memory';
  readonly sent: EmailMessage[] = [];
  fail = false;

  async send(message: EmailMessage): Promise<boolean> {
    if (this.fail) return false;
    this.sent.push(message);
    return true;
  }

  lastTo(to: string): EmailMessage | undefined {
    return this.sent.findLast((message) => message.to === to);
  }
}

export function createMailer(
  env: { RESEND_API_KEY?: string; MAIL_FROM: string },
  logger: Logger,
): Mailer {
  if (env.RESEND_API_KEY) return new ResendMailer(env.RESEND_API_KEY, env.MAIL_FROM, logger);
  return new LogMailer(logger);
}
