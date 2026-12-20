import { MessagesSquare, Plus } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { EmptyState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';

export const metadata: Metadata = { title: 'Mis tickets' };

export default function PortalTicketsPage() {
  const newTicket = (
    <Button asChild>
      <Link href="/portal/tickets/new">
        <Plus aria-hidden />
        Nuevo ticket
      </Link>
    </Button>
  );
  return (
    <>
      <PageHeader title="Mis tickets" />
      <section className="rounded-lg bg-surface shadow-ring">
        <EmptyState
          icon={MessagesSquare}
          title="Todavía no tenés tickets"
          description="Cuando nos escribas una consulta, vas a ver acá su estado y las respuestas del equipo."
          action={newTicket}
        />
      </section>
    </>
  );
}
