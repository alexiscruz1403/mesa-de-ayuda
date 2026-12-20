import type { Metadata } from 'next';
import { PortalTicketList } from '@/components/tickets/portal-tickets';

export const metadata: Metadata = { title: 'Mis tickets' };

export default function PortalTicketsPage() {
  return <PortalTicketList />;
}
