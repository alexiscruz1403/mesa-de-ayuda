import {
  type AuthSession,
  type ForgotPasswordInput,
  type LoginInput,
  type MeResponse,
  type RegisterInput,
  type ResetPasswordInput,
  rolePermissions,
} from '@helpdesk/shared';
import type { Logger } from 'pino';
import type { Db } from '../../db/prisma';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  UnauthorizedError,
} from '../../lib/errors';
import {
  customerWelcomeEmail,
  type Mailer,
  passwordResetEmail,
  staffInvitationEmail,
} from '../../lib/mailer';
import { dummyPasswordHash, hashPassword, verifyPassword } from '../../lib/password';
import {
  durationToMs,
  generateOpaqueToken,
  hashToken,
  signAccessToken,
  type TokenConfig,
} from '../../lib/tokens';
import { getCompanyName } from '../settings/settings.repository';
import { AuthRepository, type Principal, type PrincipalRef } from './auth.repository';

export const RESET_TOKEN_MINUTES = 30;
export const INVITATION_TOKEN_HOURS = 72;
/** A refresh token revoked this recently is a race between tabs, not a stolen token. */
const REFRESH_RACE_WINDOW_MS = 30_000;

export interface AuthConfig extends TokenConfig {
  REFRESH_TOKEN_TTL: string;
  APP_URL: string;
}

export interface ClientMeta {
  userAgent?: string;
  ip?: string;
}

/** Session plus the raw refresh token, which the controller puts in the httpOnly cookie. */
export interface IssuedSession {
  session: AuthSession;
  refreshToken: string;
  refreshExpiresAt: Date;
}

const roleLabel: Record<string, string> = {
  admin: 'administrador',
  supervisor: 'supervisor',
  agent: 'agente',
};

export class AuthService {
  private readonly repo: AuthRepository;

  constructor(
    private readonly db: Db,
    private readonly config: AuthConfig,
    private readonly mailer: Mailer,
    private readonly logger: Logger,
  ) {
    this.repo = new AuthRepository(db);
  }

  async register(input: RegisterInput, meta: ClientMeta): Promise<IssuedSession> {
    if (await this.repo.customerEmailExists(input.email)) {
      throw new ConflictError(
        'EMAIL_TAKEN',
        'Ya existe una cuenta con ese email. Si nunca elegiste una contraseña, usá «Olvidé mi contraseña».',
      );
    }
    const principal = await this.repo.createCustomer({
      email: input.email,
      fullName: input.fullName,
      passwordHash: await hashPassword(input.password),
    });
    const company = await getCompanyName(this.db);
    void this.mailer.send({
      to: principal.email,
      ...customerWelcomeEmail({
        company,
        name: principal.fullName,
        url: `${this.config.APP_URL}/portal/tickets`,
      }),
    });
    return this.issue(principal, meta);
  }

  async login(input: LoginInput, meta: ClientMeta): Promise<IssuedSession> {
    const principal = await this.repo.findByEmail(input.email, input.type);
    if (!principal?.passwordHash) {
      // Same work as a real check, so response times do not reveal which emails exist.
      await verifyPassword(await dummyPasswordHash(), input.password);
      throw invalidCredentials();
    }
    if (!(await verifyPassword(principal.passwordHash, input.password))) throw invalidCredentials();
    if (!principal.canSignIn) {
      throw new ForbiddenError(
        'Tu cuenta está desactivada. Pedile a un administrador que la reactive.',
        'ACCOUNT_DISABLED',
      );
    }
    return this.issue(principal, meta);
  }

  /** Rotates the refresh token. A reused (stolen) token revokes every session of its owner. */
  async refresh(rawToken: string | undefined, meta: ClientMeta): Promise<IssuedSession> {
    if (!rawToken) throw new UnauthorizedError('No hay una sesión activa', 'NO_SESSION');
    const token = await this.repo.findRefreshToken(hashToken(rawToken));
    if (!token) throw new UnauthorizedError('La sesión no es válida', 'INVALID_SESSION');
    const ref: PrincipalRef = token.userId
      ? { id: token.userId, kind: 'staff' }
      : { id: token.customerId!, kind: 'customer' };

    if (token.revokedAt || !(await this.repo.revokeRefreshToken(token.id))) {
      const revokedAt = token.revokedAt ?? new Date();
      if (Date.now() - revokedAt.getTime() < REFRESH_RACE_WINDOW_MS) {
        // Another tab rotated it a moment ago; its cookie already holds the new token.
        throw new UnauthorizedError('La sesión se renovó en otra pestaña', 'REFRESH_RACE');
      }
      await this.repo.revokeAllRefreshTokens(ref);
      this.logger.warn({ principal: ref }, 'Refresh token reuse detected: sessions revoked');
      throw new UnauthorizedError('Tu sesión se cerró por seguridad', 'SESSION_REVOKED');
    }
    if (token.expiresAt <= new Date()) {
      throw new UnauthorizedError('Tu sesión expiró', 'SESSION_EXPIRED');
    }
    const principal = await this.repo.findById(ref);
    if (!principal?.canSignIn) {
      await this.repo.revokeAllRefreshTokens(ref);
      throw new UnauthorizedError('Tu cuenta está desactivada', 'ACCOUNT_DISABLED');
    }
    return this.issue(principal, meta);
  }

  async logout(rawToken: string | undefined): Promise<void> {
    if (!rawToken) return;
    const token = await this.repo.findRefreshToken(hashToken(rawToken));
    if (token) await this.repo.revokeRefreshToken(token.id);
  }

  async me(ref: PrincipalRef): Promise<MeResponse> {
    const principal = await this.repo.findById(ref);
    if (!principal?.canSignIn)
      throw new UnauthorizedError('Tu cuenta está desactivada', 'ACCOUNT_DISABLED');
    return toSessionBody(principal);
  }

  /** Always resolves: the response never tells whether the email exists. */
  async forgotPassword(input: ForgotPasswordInput): Promise<void> {
    const principal = await this.repo.findByEmail(input.email, input.type);
    if (!principal?.canSignIn) return;
    const token = await this.createResetToken(principal, RESET_TOKEN_MINUTES * 60_000);
    const company = await getCompanyName(this.db);
    await this.mailer.send({
      to: principal.email,
      ...passwordResetEmail({
        company,
        name: principal.fullName,
        url: this.resetUrl(token, principal.kind),
        expiresInMinutes: RESET_TOKEN_MINUTES,
      }),
    });
  }

  async resetPassword(input: ResetPasswordInput): Promise<void> {
    const token = await this.repo.findPasswordResetToken(hashToken(input.token));
    const invalid = new BadRequestError(
      'El enlace no es válido o ya venció. Pedí uno nuevo desde «Olvidé mi contraseña».',
    );
    if (!token || token.usedAt || token.expiresAt <= new Date()) throw invalid;
    const ref: PrincipalRef = token.userId
      ? { id: token.userId, kind: 'staff' }
      : { id: token.customerId!, kind: 'customer' };
    const ok = await this.repo.consumeResetToken(token.id, ref, await hashPassword(input.password));
    if (!ok) throw invalid;
  }

  /** Invitation for a new staff member: a 72 h link to choose their password. */
  async sendStaffInvitation(
    user: { id: string; email: string; fullName: string; role: string },
    invitedBy: string,
  ): Promise<boolean> {
    const principal: PrincipalRef = { id: user.id, kind: 'staff' };
    const token = await this.createResetToken(principal, INVITATION_TOKEN_HOURS * 3_600_000);
    const company = await getCompanyName(this.db);
    return this.mailer.send({
      to: user.email,
      ...staffInvitationEmail({
        company,
        name: user.fullName,
        invitedBy,
        role: roleLabel[user.role] ?? user.role,
        url: this.resetUrl(token, 'staff'),
        expiresInHours: INVITATION_TOKEN_HOURS,
      }),
    });
  }

  /** A 72 h link to choose a password, for customers who came by email or chat (stage 7). */
  async customerAccessUrl(customerId: string): Promise<string> {
    const ref: PrincipalRef = { id: customerId, kind: 'customer' };
    return this.resetUrl(
      await this.createResetToken(ref, INVITATION_TOKEN_HOURS * 3_600_000),
      'customer',
    );
  }

  revokeAllSessions(ref: PrincipalRef) {
    return this.repo.revokeAllRefreshTokens(ref);
  }

  private async createResetToken(ref: PrincipalRef, ttlMs: number): Promise<string> {
    const raw = generateOpaqueToken();
    await this.repo.createPasswordResetToken(ref, hashToken(raw), new Date(Date.now() + ttlMs));
    return raw;
  }

  private resetUrl(token: string, kind: PrincipalRef['kind']): string {
    const params = new URLSearchParams({ token, type: kind });
    return `${this.config.APP_URL}/reset-password?${params.toString()}`;
  }

  private async issue(principal: Principal, meta: ClientMeta): Promise<IssuedSession> {
    const refreshToken = generateOpaqueToken();
    const refreshExpiresAt = new Date(Date.now() + durationToMs(this.config.REFRESH_TOKEN_TTL));
    await this.repo.createRefreshToken(principal, {
      tokenHash: hashToken(refreshToken),
      expiresAt: refreshExpiresAt,
      userAgent: meta.userAgent?.slice(0, 500),
      ip: meta.ip,
    });
    const accessToken = signAccessToken(
      { sub: principal.id, kind: principal.kind, role: principal.role },
      this.config,
    );
    return {
      session: { accessToken, ...toSessionBody(principal) },
      refreshToken,
      refreshExpiresAt,
    };
  }
}

function invalidCredentials() {
  return new UnauthorizedError('El email o la contraseña no son correctos', 'INVALID_CREDENTIALS');
}

function toSessionBody(principal: Principal): MeResponse {
  return {
    user: {
      id: principal.id,
      kind: principal.kind,
      email: principal.email,
      fullName: principal.fullName,
      role: principal.role,
      avatarUrl: principal.avatarUrl,
    },
    permissions: [...rolePermissions[principal.role]],
  };
}
