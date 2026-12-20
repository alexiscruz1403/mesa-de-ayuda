import { type Permission, can } from '@helpdesk/shared';
import type { RequestHandler } from 'express';
import { ForbiddenError, UnauthorizedError } from '../lib/errors';

/**
 * Role check (SPEC §3): the principal needs every listed permission. Ownership (own team, own
 * tickets) is applied afterwards by the service on its queries.
 */
export function authorize(...required: Permission[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.auth) throw new UnauthorizedError();
    const { role } = req.auth;
    if (!required.every((permission) => can(role, permission))) throw new ForbiddenError();
    next();
  };
}

/** Only staff (admin, supervisor, agent). */
export const staffOnly: RequestHandler = (req, _res, next) => {
  if (!req.auth) throw new UnauthorizedError();
  if (req.auth.kind !== 'staff') throw new ForbiddenError();
  next();
};
