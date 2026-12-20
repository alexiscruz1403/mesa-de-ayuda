import { Inbox } from 'lucide-react';
import type { Metadata } from 'next';
import { EmptyState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';

export const metadata: Metadata = { title: 'Bandeja' };

export default function InboxPage() {
  return (
    <>
      <PageHeader title="Bandeja" />
      <section className="rounded-lg bg-surface shadow-ring">
        <EmptyState
          icon={Inbox}
          title="No tenés tickets asignados"
          description="Los tickets de tus equipos van a aparecer acá apenas lleguen."
        />
      </section>
    </>
  );
}
