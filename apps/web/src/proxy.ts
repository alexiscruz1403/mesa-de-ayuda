import { SESSION_HINT_COOKIE } from '@helpdesk/shared';
import { type NextRequest, NextResponse } from 'next/server';
import { canVisit, guestOnlyPaths, homeFor, isRole } from '@/lib/auth/routes';

/**
 * Optimistic redirects by role (SPEC §5.7) from the `hd_session` hint cookie set by the API.
 * It is only UX: the API checks the access token and permissions on every request.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const hint = request.cookies.get(SESSION_HINT_COOKIE)?.value;
  const role = isRole(hint) ? hint : null;

  if (guestOnlyPaths.includes(pathname)) {
    // `?expired=1` comes from a client that could not refresh: let it sign in again.
    if (role && !request.nextUrl.searchParams.has('expired')) {
      return NextResponse.redirect(new URL(homeFor(role), request.url));
    }
    return NextResponse.next();
  }

  if (!role) {
    const login = new URL('/login', request.url);
    login.searchParams.set('next', `${pathname}${search}`);
    return NextResponse.redirect(login);
  }
  if (!canVisit(role, pathname)) {
    return NextResponse.redirect(new URL(homeFor(role), request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ['/app/:path*', '/portal/:path*', '/login', '/register', '/forgot-password'],
};
