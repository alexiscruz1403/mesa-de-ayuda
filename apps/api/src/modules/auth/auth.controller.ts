import type {
  LoginInput,
  RegisterInput,
  ForgotPasswordInput,
  ResetPasswordInput,
} from '@helpdesk/shared';
import type { Request, RequestHandler, Response } from 'express';
import { AppError } from '../../lib/errors';
import { requireAuth } from '../../middlewares/authenticate';
import {
  type CookieConfig,
  REFRESH_COOKIE,
  clearSessionCookies,
  setSessionCookies,
} from './auth.cookies';
import type { AuthService, ClientMeta, IssuedSession } from './auth.service';

const meta = (req: Request): ClientMeta => ({
  userAgent: req.get('user-agent') ?? undefined,
  ip: req.ip,
});

const refreshCookie = (req: Request): string | undefined => {
  const value = (req.cookies as Record<string, unknown> | undefined)?.[REFRESH_COOKIE];
  return typeof value === 'string' ? value : undefined;
};

/** HTTP ↔ AuthService. Cookies are set here; the service never touches the response. */
export class AuthController {
  constructor(
    private readonly service: AuthService,
    private readonly cookies: CookieConfig,
  ) {}

  private respond(res: Response, issued: IssuedSession, status = 200) {
    setSessionCookies(
      res,
      this.cookies,
      issued.refreshToken,
      issued.refreshExpiresAt,
      issued.session.user.role,
    );
    res.status(status).json(issued.session);
  }

  register: RequestHandler = async (req, res) => {
    this.respond(res, await this.service.register(req.body as RegisterInput, meta(req)), 201);
  };

  login: RequestHandler = async (req, res) => {
    this.respond(res, await this.service.login(req.body as LoginInput, meta(req)));
  };

  refresh: RequestHandler = async (req, res) => {
    try {
      this.respond(res, await this.service.refresh(refreshCookie(req), meta(req)));
    } catch (error) {
      // A tab that lost the race keeps the cookies: the browser already has the new token.
      if (error instanceof AppError && error.code !== 'REFRESH_RACE') {
        clearSessionCookies(res, this.cookies);
      }
      throw error;
    }
  };

  logout: RequestHandler = async (req, res) => {
    await this.service.logout(refreshCookie(req));
    clearSessionCookies(res, this.cookies);
    res.status(204).end();
  };

  me: RequestHandler = async (req, res) => {
    res.json(await this.service.me(requireAuth(req)));
  };

  forgotPassword: RequestHandler = async (req, res) => {
    await this.service.forgotPassword(req.body as ForgotPasswordInput);
    res.status(204).end();
  };

  resetPassword: RequestHandler = async (req, res) => {
    await this.service.resetPassword(req.body as ResetPasswordInput);
    res.status(204).end();
  };
}
