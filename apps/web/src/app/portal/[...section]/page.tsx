import { ComingSoon } from '@/components/coming-soon';

export default function PortalSectionPage() {
  return (
    <section className="rounded-lg bg-surface shadow-ring">
      <ComingSoon backHref="/portal/tickets" backLabel="Ir a mis tickets" />
    </section>
  );
}
