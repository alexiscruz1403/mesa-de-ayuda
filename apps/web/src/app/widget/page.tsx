import type { Metadata } from 'next';
import { WidgetChat } from '@/components/widget/widget-chat';

export const metadata: Metadata = { title: 'Chat', robots: { index: false } };

/** Content of the widget iframe: `public/widget.js` opens it from any site. */
export default function WidgetPage() {
  return <WidgetChat />;
}
