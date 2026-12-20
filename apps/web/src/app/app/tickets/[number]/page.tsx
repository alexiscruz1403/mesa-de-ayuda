import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { TicketDetailScreen } from '@/components/tickets/ticket-detail';

type Props = { params: Promise<{ number: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { number } = await params;
  return { title: `Ticket #${number}` };
}

export default async function TicketPage({ params }: Props) {
  const number = Number((await params).number);
  if (!Number.isSafeInteger(number) || number <= 0) notFound();
  return <TicketDetailScreen number={number} />;
}
