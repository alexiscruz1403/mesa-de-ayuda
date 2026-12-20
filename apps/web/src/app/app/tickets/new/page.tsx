import type { Metadata } from 'next';
import { Suspense } from 'react';
import { StaffNewTicketForm } from '@/components/tickets/new-ticket-form';

export const metadata: Metadata = { title: 'Nuevo ticket' };

export default function NewTicketPage() {
  return (
    <Suspense>
      <StaffNewTicketForm />
    </Suspense>
  );
}
