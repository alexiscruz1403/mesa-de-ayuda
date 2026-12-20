import type { Metadata } from 'next';
import { TeamsScreen } from '@/components/teams/teams-screen';

export const metadata: Metadata = { title: 'Departamentos y equipos' };

export default function TeamsPage() {
  return <TeamsScreen />;
}
