import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PortalTicketDetail } from '@/components/tickets/portal-tickets';

type Props = { params: Promise<{ number: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { number } = await params;
  return { title: `Ticket #${number}` };
}

export default async function PortalTicketPage({ params }: Props) {
  const number = Number((await params).number);
  if (!Number.isSafeInteger(number) || number <= 0) notFound();
  return <PortalTicketDetail number={number} />;
}
