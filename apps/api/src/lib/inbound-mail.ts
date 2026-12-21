import { Resend } from 'resend';
import { z } from 'zod';

/** The part of the `email.received` webhook that matters here: the content is asked for later. */
export interface InboundNotice {
  providerId: string;
  from: string;
  subject: string;
  messageId: string | null;
}

export interface InboundFile {
  fileName: string;
  mimeType: string;
  size: number;
  /** Shown inside the html (logos of a signature) instead of attached on purpose. */
  inline: boolean;
  download(): Promise<Uint8Array>;
}

export interface InboundContent {
  from: string;
  /** Every address it was sent to: To, Cc, Bcc and the envelope. */
  recipients: string[];
  subject: string;
  text: string | null;
  html: string | null;
  messageId: string | null;
  /** Names in lower case. */
  headers: Record<string, string>;
  /** Result of DMARC, or null when the provider does not report it. */
  dmarc: string | null;
  hasFiles: boolean;
}

export interface WebhookHeaders {
  id: string;
  timestamp: string;
  signature: string;
}

/** The provider that receives the emails (stage 7); tests swap in a fake. */
export interface InboundMail {
  /** Checks the signature over the raw body. Null: a valid event that is not a new email. Throws when the signature is wrong. */
  verify(payload: string, headers: WebhookHeaders): InboundNotice | null;
  content(providerId: string): Promise<InboundContent>;
  files(providerId: string): Promise<InboundFile[]>;
}

const eventSchema = z.object({
  type: z.string(),
  data: z.looseObject({
    email_id: z.string().optional(),
    from: z.string().optional(),
    subject: z.string().nullish(),
    message_id: z.string().nullish(),
  }),
});

/** Read leniently: the SDK types do not cover `authentication` yet. */
const authenticationSchema = z.object({
  authentication: z.object({ dmarc: z.union([z.string(), z.looseObject({})]).nullish() }).nullish(),
});

function dmarcOf(data: unknown): string | null {
  const value = authenticationSchema.safeParse(data).data?.authentication?.dmarc;
  if (typeof value === 'string') return value.toLowerCase();
  const result = value?.result ?? value?.status;
  return typeof result === 'string' ? result.toLowerCase() : null;
}

const DOWNLOAD_TIMEOUT_MS = 30_000;

export class ResendInboundMail implements InboundMail {
  private readonly client: Resend;

  constructor(
    apiKey: string,
    private readonly webhookSecret: string,
  ) {
    this.client = new Resend(apiKey);
  }

  verify(payload: string, headers: WebhookHeaders): InboundNotice | null {
    const event = eventSchema.parse(
      this.client.webhooks.verify({ payload, headers, webhookSecret: this.webhookSecret }),
    );
    const { data } = event;
    if (event.type !== 'email.received' || !data.email_id) return null;
    return {
      providerId: data.email_id,
      from: data.from ?? '',
      subject: data.subject ?? '',
      messageId: data.message_id ?? null,
    };
  }

  async content(providerId: string): Promise<InboundContent> {
    const { data, error } = await this.client.emails.receiving.get(providerId, {
      // Inline images as data: URIs would only make the html heavier.
      html_format: 'cid',
    });
    if (error) throw new Error(`Resend: ${error.message}`);
    return {
      from: data.from,
      recipients: [
        ...(data.to ?? []),
        ...(data.cc ?? []),
        ...(data.bcc ?? []),
        ...(data.received_for ?? []),
      ],
      subject: data.subject ?? '',
      text: data.text,
      html: data.html,
      messageId: data.message_id ?? null,
      headers: Object.fromEntries(
        Object.entries(data.headers ?? {}).map(([name, value]) => [
          name.toLowerCase(),
          String(value),
        ]),
      ),
      dmarc: dmarcOf(data),
      hasFiles: (data.attachments ?? []).length > 0,
    };
  }

  async files(providerId: string): Promise<InboundFile[]> {
    const { data, error } = await this.client.emails.receiving.attachments.list({
      emailId: providerId,
    });
    if (error) throw new Error(`Resend: ${error.message}`);
    return data.data.map((file) => ({
      fileName: file.filename ?? 'archivo',
      mimeType: file.content_type,
      size: file.size,
      inline: file.content_disposition === 'inline',
      download: async () => {
        const res = await fetch(file.download_url, {
          signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
        });
        if (!res.ok) throw new Error(`The file could not be downloaded (${res.status})`);
        return new Uint8Array(await res.arrayBuffer());
      },
    }));
  }
}

/** Null unless the key, the webhook secret and the address are all set: inbound email stays off. */
export function createInboundMail(env: {
  RESEND_API_KEY?: string;
  RESEND_WEBHOOK_SECRET?: string;
  INBOUND_EMAIL_ADDRESS?: string;
}): InboundMail | null {
  if (!env.RESEND_API_KEY || !env.RESEND_WEBHOOK_SECRET || !env.INBOUND_EMAIL_ADDRESS) return null;
  return new ResendInboundMail(env.RESEND_API_KEY, env.RESEND_WEBHOOK_SECRET);
}
