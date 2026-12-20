import type { AccountKind, Role } from '@helpdesk/shared';

declare global {
  namespace Express {
    interface Request {
      /** Set by the authenticate middleware. */
      auth?: { id: string; kind: AccountKind; role: Role };
    }
  }
}

export {};
