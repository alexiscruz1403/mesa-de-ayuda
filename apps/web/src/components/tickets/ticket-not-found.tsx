import { SearchX } from 'lucide-react';
import Link from 'next/link';
import { EmptyState } from '@/components/empty-state';
import { Button } from '@/components/ui/button';

/** 404 of a ticket: also what an out-of-scope ticket looks like (RNF-03). */
export function TicketNotFound({ backHref, backLabel }: { backHref: string; backLabel: string }) {
  return (
    <section className="rounded-lg bg-surface shadow-ring">
      <EmptyState
        icon={SearchX}
        title="No encontramos ese ticket"
        description="Puede que el número esté mal o que no tengas acceso a él."
        action={
          <Button asChild variant="secondary">
            <Link href={backHref}>{backLabel}</Link>
          </Button>
        }
      />
    </section>
  );
}
