import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
} from '@helpdesk/shared';
import { type RequestHandler, Router } from 'express';
import { authRateLimit } from '../../middlewares/rate-limit';
import { validate } from '../../middlewares/validate';
import { AuthController } from './auth.controller';
import type { AuthService } from './auth.service';

export interface AuthRoutesDeps {
  service: AuthService;
  authenticate: RequestHandler;
  secureCookies: boolean;
  rateLimit: boolean;
}

export function authRoutes({
  service,
  authenticate,
  secureCookies,
  rateLimit,
}: AuthRoutesDeps): Router {
  const c = new AuthController(service, { secure: secureCookies });
  const limits = { enabled: rateLimit };
  const router = Router();

  router.post(
    '/auth/register',
    authRateLimit(limits, 10, 60),
    validate({ body: registerSchema }),
    c.register,
  );
  router.post(
    '/auth/login',
    authRateLimit(limits, 10, 15, true),
    validate({ body: loginSchema }),
    c.login,
  );
  router.post('/auth/refresh', c.refresh);
  // Works with only the cookie: an expired access token must not prevent signing out.
  router.post('/auth/logout', c.logout);
  router.post(
    '/auth/forgot-password',
    authRateLimit(limits, 5),
    validate({ body: forgotPasswordSchema }),
    c.forgotPassword,
  );
  router.post(
    '/auth/reset-password',
    authRateLimit(limits, 10),
    validate({ body: resetPasswordSchema }),
    c.resetPassword,
  );
  router.get('/auth/me', authenticate, c.me);
  return router;
}
