import { Construction } from 'lucide-react';
import Link from 'next/link';
import { EmptyState } from '@/components/empty-state';
import { Button } from '@/components/ui/button';

/** Placeholder for sections that arrive in later stages of the roadmap. */
export function ComingSoon({ backHref, backLabel }: { backHref: string; backLabel: string }) {
  return (
    <EmptyState
      icon={Construction}
      title="Esta sección todavía no está disponible"
      description="La estamos construyendo. Mientras tanto, podés seguir desde el inicio."
      action={
        <Button asChild variant="secondary">
          <Link href={backHref}>{backLabel}</Link>
        </Button>
      }
    />
  );
}
