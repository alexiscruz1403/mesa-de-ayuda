import { convert } from 'html-to-text';

/** `"Ana Pérez" <ana@acme.com>` → its name and address in lower case; null when there is none. */
export function parseAddress(value: string): { email: string; name: string | null } | null {
  const angle = /^(.*)<([^<>\s]+@[^<>\s]+)>\s*$/s.exec(value.trim());
  const email = (angle ? angle[2]! : value.trim()).toLowerCase();
  if (!/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(email) || email.length > 254) return null;
  const name = angle?.[1]!.trim().replace(/^"|"$/g, '').replace(/\\(.)/g, '$1').trim();
  return { email, name: name || null };
}

/** A name to show: the one of the sender, or the part before the @. */
export function senderName(address: { email: string; name: string | null }): string {
  const name = (address.name ?? '').replace(/[\p{Cc}<>]/gu, '').trim();
  return (name.length >= 2 ? name : address.email.split('@')[0]!).slice(0, 120);
}

export function htmlToPlainText(html: string): string {
  return convert(html, {
    wordwrap: false,
    limits: { maxInputLength: 1_000_000 },
    selectors: [
      { selector: 'img', format: 'skip' },
      { selector: 'a', options: { hideLinkHrefIfSameAsText: true } },
    ],
  });
}

/** Text of the email, without the control characters that Postgres refuses. */
export function bodyText(content: { text: string | null; html: string | null }): string {
  const raw = content.text?.trim()
    ? content.text
    : content.html
      ? htmlToPlainText(content.html)
      : '';
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/[^\P{Cc}\n\t]/gu, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** First line of what the mail clients add above the quoted message. */
const QUOTE_STARTS = [
  // Gmail, Apple Mail: «El lun, 21 dic 2026 a las 10:02, Soporte (<…>) escribió:»
  /^(?:El|On|Em|Le)\s(?=.*\d).{5,300}(?:escribió|wrote|escreveu|a écrit)\s*:\s*$/i,
  // Outlook.
  /^-{2,}\s*(?:Mensaje original|Original Message|Mensagem original)\s*-{2,}$/i,
  /^_{20,}$/,
  /^\*{0,2}(?:De|From)\s*:\*{0,2}\s.+@.+$/i,
];

/** Only what the person wrote in a reply: cuts the quoted message below it. */
export function stripQuotedText(text: string): string {
  const lines = text.split('\n');
  let end = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim();
    // Gmail wraps the attribution in two lines when it is long.
    const joined = `${line} ${lines[i + 1]?.trim() ?? ''}`;
    const starts =
      QUOTE_STARTS.some((pattern) => pattern.test(line)) || QUOTE_STARTS[0]!.test(joined);
    // A block of «>» that reaches the end is the quoted message; one in the middle is an answer
    // written between the lines and stays.
    const quoted =
      line.startsWith('>') && lines.slice(i).every((l) => !l.trim() || l.trim().startsWith('>'));
    if (starts || quoted) {
      end = i;
      break;
    }
  }
  return lines.slice(0, end).join('\n').trim();
}

/** Ids of the messages this one answers, without the angle brackets. */
export function referencedIds(headers: Record<string, string>): string[] {
  const text = `${headers['in-reply-to'] ?? ''} ${headers['references'] ?? ''}`;
  return [...new Set([...text.matchAll(/<([^<>\s]+)>/g)].map((m) => m[1]!))];
}

/** `Re: Recibimos tu consulta #1042` → 1042. */
export function ticketNumberInSubject(subject: string): number | null {
  const match = /#(\d{4,9})\b/.exec(subject);
  return match ? Number(match[1]) : null;
}

/**
 * Emails nobody typed: vacation replies, bounces, newsletters and lists. Opening a ticket for them
 * would answer back and could start a loop.
 */
export function isAutomatic(email: string, headers: Record<string, string>): boolean {
  const auto = headers['auto-submitted']?.toLowerCase().trim();
  if (auto && !auto.startsWith('no')) return true;
  if (/^(?:bulk|list|junk|auto_reply)\b/i.test(headers['precedence']?.trim() ?? '')) return true;
  if (['list-id', 'list-unsubscribe', 'x-autoreply', 'x-autorespond'].some((h) => headers[h])) {
    return true;
  }
  if (headers['return-path']?.trim() === '<>') return true;
  return /^(?:mailer-daemon|postmaster)@/i.test(email);
}
