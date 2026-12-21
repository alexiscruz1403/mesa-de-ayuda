import type { Metadata } from 'next';
import { CannedScreen } from '@/components/canned/canned-screen';

export const metadata: Metadata = { title: 'Respuestas predefinidas' };

export default function CannedPage() {
  return <CannedScreen />;
}
