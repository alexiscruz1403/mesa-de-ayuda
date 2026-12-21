import { createHash, randomBytes } from 'node:crypto';
import { type AccountKind, type Role, WIDGET_TOKEN_DAYS } from '@helpdesk/shared';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { UnauthorizedError } from './errors';

export interface AccessTokenPayload {
  /** User or customer id. */
  sub: string;
  kind: AccountKind;
  role: Role;
}

export interface TokenConfig {
  JWT_ACCESS_SECRET: string;
  ACCESS_TOKEN_TTL: string;
}

const ISSUER = 'helpdesk-api';

export function signAccessToken(payload: AccessTokenPayload, config: TokenConfig): string {
  return jwt.sign({ kind: payload.kind, role: payload.role }, config.JWT_ACCESS_SECRET, {
    subject: payload.sub,
    issuer: ISSUER,
    algorithm: 'HS256',
    expiresIn: config.ACCESS_TOKEN_TTL as SignOptions['expiresIn'],
  });
}

export function verifyAccessToken(token: string, config: TokenConfig): AccessTokenPayload {
  try {
    const decoded = jwt.verify(token, config.JWT_ACCESS_SECRET, {
      issuer: ISSUER,
      algorithms: ['HS256'],
    });
    if (typeof decoded === 'string' || !decoded.sub) throw new Error('Malformed token');
    const { sub, kind, role } = decoded as jwt.JwtPayload & Partial<AccessTokenPayload>;
    if ((kind !== 'staff' && kind !== 'customer') || typeof role !== 'string') {
      throw new Error('Malformed token');
    }
    return { sub: sub!, kind, role };
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      throw new UnauthorizedError('Tu sesión expiró', 'TOKEN_EXPIRED');
    }
    throw new UnauthorizedError('La sesión no es válida', 'INVALID_TOKEN');
  }
}

/**
 * Token of a chat widget visitor (stage 7): one conversation and nothing else. Its own issuer makes
 * `verifyAccessToken` refuse it, so it opens no other route.
 */
const WIDGET_ISSUER = 'helpdesk-widget';

export interface WidgetTokenPayload {
  customerId: string;
  ticketId: string;
}

export function signWidgetToken(payload: WidgetTokenPayload, config: TokenConfig): string {
  return jwt.sign({ ticketId: payload.ticketId }, config.JWT_ACCESS_SECRET, {
    subject: payload.customerId,
    issuer: WIDGET_ISSUER,
    algorithm: 'HS256',
    expiresIn: `${WIDGET_TOKEN_DAYS}d`,
  });
}

export function verifyWidgetToken(token: string, config: TokenConfig): WidgetTokenPayload {
  try {
    const decoded = jwt.verify(token, config.JWT_ACCESS_SECRET, {
      issuer: WIDGET_ISSUER,
      algorithms: ['HS256'],
    });
    if (typeof decoded === 'string' || !decoded.sub || typeof decoded.ticketId !== 'string') {
      throw new Error('Malformed token');
    }
    return { customerId: decoded.sub, ticketId: decoded.ticketId };
  } catch {
    throw new UnauthorizedError('La conversación no es válida o venció', 'INVALID_WIDGET_TOKEN');
  }
}

/** Opaque random token (refresh, password reset). Only its hash is stored. */
export function generateOpaqueToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

const UNITS: Record<string, number> = { s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 };

/** "15m", "7d", "3600s" → milliseconds. */
export function durationToMs(value: string): number {
  const match = /^(\d+)\s*([smhd])$/.exec(value.trim());
  if (!match) throw new Error(`Invalid duration "${value}" (use 30s, 15m, 12h or 7d)`);
  return Number(match[1]) * UNITS[match[2]!]!;
}
