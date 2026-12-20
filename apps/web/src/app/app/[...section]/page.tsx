import { ComingSoon } from '@/components/coming-soon';

export default function ConsoleSectionPage() {
  return (
    <section className="rounded-lg bg-surface shadow-ring">
      <ComingSoon backHref="/app/inbox" backLabel="Ir a la bandeja" />
    </section>
  );
}
