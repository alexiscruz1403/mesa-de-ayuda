import type { Db } from '../../db/prisma';
import type { AccountKind } from '@helpdesk/shared';

/** A user or customer, reduced to what authentication needs. */
export interface Principal {
  id: string;
  kind: AccountKind;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  role: 'admin' | 'supervisor' | 'agent' | 'customer';
  passwordHash: string | null;
  /** False for deactivated staff or soft-deleted accounts. */
  canSignIn: boolean;
}

export interface PrincipalRef {
  id: string;
  kind: AccountKind;
}

const owner = (ref: PrincipalRef) =>
  ref.kind === 'staff' ? { userId: ref.id } : { customerId: ref.id };

export class AuthRepository {
  constructor(private readonly db: Db) {}

  async findByEmail(email: string, kind: AccountKind): Promise<Principal | null> {
    if (kind === 'staff') {
      const user = await this.db.user.findUnique({ where: { email } });
      return user ? fromUser(user) : null;
    }
    const customer = await this.db.customer.findUnique({ where: { email } });
    return customer ? fromCustomer(customer) : null;
  }

  async findById(ref: PrincipalRef): Promise<Principal | null> {
    if (ref.kind === 'staff') {
      const user = await this.db.user.findUnique({ where: { id: ref.id } });
      return user ? fromUser(user) : null;
    }
    const customer = await this.db.customer.findUnique({ where: { id: ref.id } });
    return customer ? fromCustomer(customer) : null;
  }

  customerEmailExists(email: string) {
    return this.db.customer.findUnique({ where: { email }, select: { id: true } });
  }

  async createCustomer(input: { email: string; fullName: string; passwordHash: string }) {
    return fromCustomer(await this.db.customer.create({ data: input }));
  }

  createRefreshToken(
    ref: PrincipalRef,
    data: { tokenHash: string; expiresAt: Date; userAgent?: string; ip?: string },
  ) {
    return this.db.refreshToken.create({ data: { ...owner(ref), ...data } });
  }

  findRefreshToken(tokenHash: string) {
    return this.db.refreshToken.findUnique({ where: { tokenHash } });
  }

  /** Revokes the token only if it is still active; false when another request revoked it first. */
  async revokeRefreshToken(id: string): Promise<boolean> {
    const { count } = await this.db.refreshToken.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return count === 1;
  }

  revokeAllRefreshTokens(ref: PrincipalRef) {
    return this.db.refreshToken.updateMany({
      where: { ...owner(ref), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  createPasswordResetToken(ref: PrincipalRef, tokenHash: string, expiresAt: Date) {
    return this.db.passwordResetToken.create({ data: { ...owner(ref), tokenHash, expiresAt } });
  }

  findPasswordResetToken(tokenHash: string) {
    return this.db.passwordResetToken.findUnique({ where: { tokenHash } });
  }

  /**
   * Uses the reset token and sets the password in one transaction: marks it used (only once),
   * invalidates the other reset tokens and revokes every session.
   */
  async consumeResetToken(tokenId: string, ref: PrincipalRef, passwordHash: string) {
    return this.db.$transaction(async (tx) => {
      const now = new Date();
      const { count } = await tx.passwordResetToken.updateMany({
        where: { id: tokenId, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (count !== 1) return false;
      await tx.passwordResetToken.updateMany({
        where: { ...owner(ref), usedAt: null },
        data: { usedAt: now },
      });
      if (ref.kind === 'staff') {
        await tx.user.update({ where: { id: ref.id }, data: { passwordHash } });
      } else {
        await tx.customer.update({ where: { id: ref.id }, data: { passwordHash } });
      }
      await tx.refreshToken.updateMany({
        where: { ...owner(ref), revokedAt: null },
        data: { revokedAt: now },
      });
      return true;
    });
  }
}

function fromUser(user: {
  id: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  role: 'admin' | 'supervisor' | 'agent';
  passwordHash: string;
  isActive: boolean;
  deletedAt: Date | null;
}): Principal {
  return {
    id: user.id,
    kind: 'staff',
    email: user.email,
    fullName: user.fullName,
    avatarUrl: user.avatarUrl,
    role: user.role,
    passwordHash: user.passwordHash,
    canSignIn: user.isActive && !user.deletedAt,
  };
}

function fromCustomer(customer: {
  id: string;
  email: string;
  fullName: string;
  passwordHash: string | null;
  deletedAt: Date | null;
}): Principal {
  return {
    id: customer.id,
    kind: 'customer',
    email: customer.email,
    fullName: customer.fullName,
    avatarUrl: null,
    role: 'customer',
    passwordHash: customer.passwordHash,
    canSignIn: !customer.deletedAt,
  };
}
