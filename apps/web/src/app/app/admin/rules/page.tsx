import type { Metadata } from 'next';
import { RulesScreen } from '@/components/rules/rules-screen';

export const metadata: Metadata = { title: 'Reglas de asignación' };

export default function RulesPage() {
  return <RulesScreen />;
}
