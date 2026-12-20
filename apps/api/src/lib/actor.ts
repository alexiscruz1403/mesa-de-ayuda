import type { AccountKind, Role } from '@helpdesk/shared';

/** The signed-in principal, as services receive it. */
export interface Actor {
  id: string;
  kind: AccountKind;
  role: Role;
}
