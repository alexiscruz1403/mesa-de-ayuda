import type { Metadata } from 'next';
import { Suspense } from 'react';
import { InboxScreen } from '@/components/tickets/inbox-screen';

export const metadata: Metadata = { title: 'Bandeja' };

export default function InboxPage() {
  // useSearchParams needs a Suspense boundary for the static render.
  return (
    <Suspense>
      <InboxScreen />
    </Suspense>
  );
}
