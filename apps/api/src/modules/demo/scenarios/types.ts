import type { TicketPriority } from '@helpdesk/shared';
import type { CategoryKey, TagKey } from '../seed/catalog.data';
import type { Audience } from '../seed/companies.data';

/** Where a line leaves the ticket, besides what the app does on its own. */
export type LineStatus = 'pending' | 'on_hold' | 'resolved';

export interface Line {
  by: 'agent' | 'customer';
  /** Internal note: only staff reads it. */
  note?: boolean;
  text: string;
  status?: LineStatus;
}

/**
 * A story a ticket can tell. Texts hold `{slots}`; `{nombre}` is the customer and `{hola}`,
 * `{gracias}` and `{chau}` vary on their own.
 */
export interface Scenario {
  key: string;
  audience: Audience;
  category: CategoryKey;
  priority: TicketPriority;
  tags: TagKey[];
  subject: string;
  description: string;
  slots: Record<string, readonly string[]>;
  lines: Line[];
  /** File that goes with the description, in the seed. */
  attachment?: string;
}

export const agent = (text: string, status?: LineStatus): Line => ({ by: 'agent', text, status });
export const customer = (text: string, status?: 'resolved'): Line => ({
  by: 'customer',
  text,
  status,
});
export const note = (text: string): Line => ({ by: 'agent', note: true, text });

type Options = {
  tags?: TagKey[];
  slots?: Record<string, readonly string[]>;
  attachment?: string;
};

/** `[key, category, priority, subject, description, lines, options]`. */
export type ScenarioRow = [string, CategoryKey, TicketPriority, string, string, Line[], Options?];

export const scenarios = (
  audience: Audience,
  shared: Record<string, readonly string[]>,
  rows: ScenarioRow[],
): Scenario[] =>
  rows.map(([key, category, priority, subject, description, lines, options = {}]) => ({
    key: `${audience}/${key}`,
    audience,
    category,
    priority,
    subject,
    description,
    lines,
    tags: options.tags ?? [],
    slots: { ...shared, ...options.slots },
    attachment: options.attachment,
  }));
