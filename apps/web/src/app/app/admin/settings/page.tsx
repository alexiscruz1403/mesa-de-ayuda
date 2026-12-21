import type { Metadata } from 'next';
import { SettingsScreen } from '@/components/settings/settings-screen';

export const metadata: Metadata = { title: 'Configuración' };

export default function SettingsPage() {
  return <SettingsScreen />;
}
