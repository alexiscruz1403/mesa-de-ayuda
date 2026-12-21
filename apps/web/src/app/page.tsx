import { ArrowRight, Globe, Inbox } from 'lucide-react';
import Link from 'next/link';
import { ApiStatus } from '@/components/api-status';
import { Logo } from '@/components/logo';
import { ThemeToggle } from '@/components/theme-toggle';

const entries = [
  {
    href: '/portal/tickets',
    icon: Globe,
    title: 'Portal del cliente',
    description: 'Abrí consultas, seguí su estado y chateá con el equipo.',
  },
  {
    href: '/app/inbox',
    icon: Inbox,
    title: 'Consola de agentes',
    description: 'Bandeja por equipos, prioridades y SLA a la vista.',
  },
];

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-[640px] flex-col justify-center gap-8 px-[var(--pad)] py-12">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-2.5 text-[15px] font-semibold">
          <Logo />
          HelpDesk
        </span>
        <ThemeToggle />
      </div>
      <div>
        <h1 className="text-[24px] font-semibold tracking-[-0.025em]">
          Soporte para clientes, en tiempo real
        </h1>
        <p className="mt-1.5 text-ink-2">
          Tickets, conversaciones en vivo, SLA con horario laboral y asignación automática.
        </p>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2">
        {entries.map((entry) => (
          <li key={entry.href}>
            <Link
              href={entry.href}
              className="group flex h-full flex-col gap-2 rounded-lg bg-surface p-5 shadow-ring transition-[background-color,transform] duration-150 ease-out hover:bg-surface-2 active:scale-[.97]"
            >
              <entry.icon aria-hidden className="size-[18px] text-ink-2" strokeWidth={1.75} />
              <span className="flex items-center gap-1.5 font-semibold">
                {entry.title}
                <ArrowRight
                  aria-hidden
                  className="size-3.5 text-ink-3 transition-transform duration-150 ease-out group-hover:translate-x-0.5"
                  strokeWidth={1.75}
                />
              </span>
              <span className="text-[13.5px] text-ink-2">{entry.description}</span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="text-[13.5px] text-ink-2">
        También podés{' '}
        <Link href="/demo" className="font-medium text-ink underline underline-offset-2">
          probar el widget de chat en un sitio de ejemplo
        </Link>
        .
      </p>
      <div className="rounded-lg bg-surface px-5 py-4 shadow-ring">
        <ApiStatus />
      </div>
    </main>
  );
}
