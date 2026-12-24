import type { EmailMessage, Mailer } from '../../lib/mailer';
import { CUSTOMERS } from './seed/companies.data';
import { STAFF } from './seed/organization.data';

const seeded = new Set([...STAFF, ...CUSTOMERS].map((person) => person.email));

/** The addresses of the demo do not exist: writing to them would only produce bounces. */
export class DemoMailer implements Mailer {
  readonly kind: Mailer['kind'];

  constructor(private readonly mailer: Mailer) {
    this.kind = mailer.kind;
  }

  async send(message: EmailMessage): Promise<boolean> {
    if (seeded.has(message.to.trim().toLowerCase())) return true;
    return this.mailer.send(message);
  }
}
