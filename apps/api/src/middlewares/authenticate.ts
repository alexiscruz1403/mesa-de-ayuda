import type { Request, RequestHandler } from 'express';
import { UnauthorizedError } from '../lib/errors';
import { type TokenConfig, verifyAccessToken } from '../lib/tokens';

/** Verifies `Authorization: Bearer <access>` and sets `req.auth`. 401 when missing or invalid. */
export function authenticate(config: TokenConfig): RequestHandler {
  return (req, _res, next) => {
    const header = req.headers.authorization;
    const match = header ? /^Bearer\s+(\S+)$/i.exec(header) : null;
    if (!match) throw new UnauthorizedError();
    const payload = verifyAccessToken(match[1]!, config);
    req.auth = { id: payload.sub, kind: payload.kind, role: payload.role };
    next();
  };
}

/** For handlers after `authenticate`: the signed-in principal (never undefined there). */
export function requireAuth(req: Request): NonNullable<Request['auth']> {
  if (!req.auth) throw new UnauthorizedError();
  return req.auth;
}
