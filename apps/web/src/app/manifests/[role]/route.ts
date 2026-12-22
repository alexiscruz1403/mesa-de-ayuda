import { roles } from '@helpdesk/shared';
import { isRole } from '@/lib/auth/routes';
import { manifestFor } from '@/lib/pwa/apps';

/** Web app manifest of each role, linked by `components/pwa/pwa.tsx`. */
export const dynamic = 'force-static';
export const dynamicParams = false;

export function generateStaticParams() {
  return roles.map((role) => ({ role }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ role: string }> }) {
  const { role } = await params;
  if (!isRole(role)) return new Response(null, { status: 404 });
  return Response.json(manifestFor(role), {
    headers: { 'Content-Type': 'application/manifest+json' },
  });
}
