import type { Metadata } from 'next';
import { NotificationsScreen } from '@/components/notifications/notifications-screen';

export const metadata: Metadata = { title: 'Notificaciones' };

export default function NotificationsPage() {
  return <NotificationsScreen />;
}
