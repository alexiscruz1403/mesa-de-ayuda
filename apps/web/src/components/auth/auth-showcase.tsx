import { CircleCheck, Clock, MessageSquare, UserRoundPlus } from 'lucide-react';

const notes = [
  {
    icon: UserRoundPlus,
    tone: 'text-info',
    title: 'Ticket #1042 asignado a Lucía',
    meta: 'Nivel 1 · hace 1 min',
  },
  {
    icon: MessageSquare,
    tone: 'text-ink-2',
    title: 'Carolina respondió en #1039',
    meta: '«Ya pude entrar, ¡gracias!»',
  },
  {
    icon: Clock,
    tone: 'text-warn',
    title: 'SLA en riesgo en #1037',
    meta: 'Primera respuesta vence en 12 min',
  },
  {
    icon: CircleCheck,
    tone: 'text-ok',
    title: '#1031 resuelto dentro del SLA',
    meta: 'Facturación · hace 8 min',
  },
];

/** The only "authored" moment of the product: example notifications entering in cascade. */
export function AuthShowcase() {
  return (
    <aside aria-hidden className="hidden flex-col justify-center gap-6 bg-bg-nav px-12 nav:flex">
      <div className="mx-auto w-full max-w-[380px]">
        <p className="text-[13px] font-medium text-ink-3">En vivo en la consola</p>
        <ul className="mt-4 flex flex-col gap-2.5">
          {notes.map((note, index) => (
            <li
              key={note.title}
              className="auth-note flex items-start gap-3 rounded-lg bg-surface px-4 py-3 shadow-ring"
              style={{ animationDelay: `${150 + index * 140}ms` }}
            >
              <note.icon className={`mt-0.5 size-4 shrink-0 ${note.tone}`} strokeWidth={1.75} />
              <span className="min-w-0">
                <span className="block text-[13.5px] font-medium">{note.title}</span>
                <span className="block truncate text-[12.5px] text-ink-3">{note.meta}</span>
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-6 text-[13.5px] text-ink-2">
          Tickets, conversaciones en tiempo real, SLA con horario laboral y asignación automática.
        </p>
      </div>
    </aside>
  );
}
