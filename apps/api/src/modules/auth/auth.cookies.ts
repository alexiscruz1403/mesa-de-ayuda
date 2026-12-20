import { API_PREFIX, SESSION_HINT_COOKIE } from '@helpdesk/shared';
import type { CookieOptions, Response } from 'express';

export const REFRESH_COOKIE = 'refresh_token';
/** The refresh cookie only travels to the auth routes. */
const REFRESH_PATH = `${API_PREFIX}/auth`;

export interface CookieConfig {
  secure: boolean;
}

const base = (secure: boolean): CookieOptions => ({ httpOnly: true, secure, sameSite: 'lax' });

/**
 * Refresh token (RNF-02) plus `hd_session`, a hint with the role for the optimistic redirects of
 * the Next proxy. The hint grants nothing: every API call still needs a valid access token.
 */
export function setSessionCookies(
  res: Response,
  { secure }: CookieConfig,
  refreshToken: string,
  expiresAt: Date,
  role: string,
): void {
  res.cookie(REFRESH_COOKIE, refreshToken, {
    ...base(secure),
    path: REFRESH_PATH,
    expires: expiresAt,
  });
  res.cookie(SESSION_HINT_COOKIE, role, { ...base(secure), path: '/', expires: expiresAt });
}

export function clearSessionCookies(res: Response, { secure }: CookieConfig): void {
  res.clearCookie(REFRESH_COOKIE, { ...base(secure), path: REFRESH_PATH });
  res.clearCookie(SESSION_HINT_COOKIE, { ...base(secure), path: '/' });
}
