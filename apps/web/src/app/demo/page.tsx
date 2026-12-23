import { Bike, CalendarCheck, MapPin, Wrench } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { WidgetLoader } from '@/components/demo/widget-loader';

export const metadata: Metadata = {
  title: 'Sitio de ejemplo',
  description: 'Un comercio ficticio con el widget de chat de Mesa de ayuda.',
  robots: { index: false },
};

const services = [
  {
    icon: Wrench,
    title: 'Service completo',
    text: 'Frenos, cambios, centrado de ruedas y limpieza de la transmisión.',
    price: '$ 38.000',
  },
  {
    icon: Bike,
    title: 'Alquiler por día',
    text: 'Bicis urbanas y de montaña, con casco, luces y candado.',
    price: '$ 15.000',
  },
  {
    icon: CalendarCheck,
    title: 'Turno en 48 horas',
    text: 'Reservás un horario, dejás la bici y te avisamos cuando está lista.',
    price: 'Sin cargo',
  },
];

/** A fictional shop that pasted the widget script, to try it as a visitor. */
export default function DemoPage() {
  return (
    <div className="min-h-dvh">
      <p className="bg-surface-3 px-[var(--pad)] py-2 text-center text-[12.5px] text-ink-2">
        Comercio ficticio para probar el widget de chat.{' '}
        <Link href="/" className="font-medium text-ink underline underline-offset-2">
          Volver a Mesa de ayuda
        </Link>
      </p>
      <main className="mx-auto max-w-[960px] px-[var(--pad)] pt-6 pb-28">
        <header className="flex items-center justify-between">
          <span className="flex items-center gap-2 text-[16px] font-semibold tracking-[-0.02em]">
            <Bike aria-hidden className="size-5" strokeWidth={1.75} />
            Taller Pedal
          </span>
          <span className="flex items-center gap-1.5 text-[13px] text-ink-2">
            <MapPin aria-hidden className="size-3.5" strokeWidth={1.75} />
            Paraná
          </span>
        </header>
        <section className="max-w-[560px] py-16 sm:py-24">
          <h1 className="text-[34px] leading-[1.1] font-semibold tracking-[-0.03em] sm:text-[46px]">
            Tu bici lista para salir el finde
          </h1>
          <p className="mt-4 text-[16px] leading-relaxed text-ink-2">
            Arreglamos, alquilamos y te asesoramos. ¿Tenés una duda? Escribinos por el chat de abajo
            y te respondemos al momento.
          </p>
        </section>
        <section aria-labelledby="servicios">
          <h2 id="servicios" className="text-[18px] font-semibold tracking-[-0.015em]">
            Servicios
          </h2>
          <ul className="mt-3 divide-y divide-line border-y border-line">
            {services.map((service) => (
              <li key={service.title} className="flex items-start gap-4 py-5">
                <service.icon
                  aria-hidden
                  className="mt-0.5 size-5 shrink-0 text-ink-2"
                  strokeWidth={1.75}
                />
                <div className="min-w-0 flex-1">
                  <h3 className="text-[15px] font-semibold">{service.title}</h3>
                  <p className="mt-0.5 text-[14px] text-ink-2">{service.text}</p>
                </div>
                <span className="text-[14px] font-medium whitespace-nowrap">{service.price}</span>
              </li>
            ))}
          </ul>
        </section>
      </main>
      <WidgetLoader />
    </div>
  );
}
