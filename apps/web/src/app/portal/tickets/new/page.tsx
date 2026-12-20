import type { Metadata } from 'next';
import { PortalNewTicketForm } from '@/components/tickets/new-ticket-form';

export const metadata: Metadata = { title: 'Nuevo ticket' };

export default function PortalNewTicketPage() {
  return <PortalNewTicketForm />;
}
