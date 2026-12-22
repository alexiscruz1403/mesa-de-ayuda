'use client';

import { type CannedResponse, type TicketDetail, renderCannedResponse } from '@helpdesk/shared';
import { MessagesSquare, Search } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { OptionsSkeleton } from '@/components/skeletons';
import { useCannedResponses } from '@/components/canned/use-canned';
import { Button } from '@/components/ui/button';
import { useSession } from '@/lib/auth/auth-provider';
import { cn } from '@/lib/utils';

const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/** Filters by title first, then by text; accents do not matter. */
export function filterCanned(items: CannedResponse[], query: string): CannedResponse[] {
  const q = normalize(query.trim());
  if (!q) return items;
  const byTitle = items.filter((i) => normalize(i.title).includes(q));
  const byBody = items.filter((i) => !byTitle.includes(i) && normalize(i.body).includes(q));
  return [...byTitle, ...byBody];
}

/**
 * «Respuestas» in the composer (RF-23): search, ↑ ↓ and Enter insert the response with the
 * ticket's variables already replaced.
 */
export function CannedPicker({
  ticket,
  onInsert,
}: {
  ticket: TicketDetail;
  onInsert: (text: string) => void;
}) {
  const { user } = useSession();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const responses = useCannedResponses(open);
  const root = useRef<HTMLDivElement>(null);
  const listId = useId();

  const items = useMemo(() => filterCanned(responses.data ?? [], query), [responses.data, query]);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);

  function pick(item: CannedResponse | undefined) {
    if (!item) return;
    onInsert(
      renderCannedResponse(item.body, {
        customer: ticket.customer,
        ticket: { number: ticket.number, subject: ticket.subject },
        agent: { fullName: user?.fullName ?? '' },
      }),
    );
    setOpen(false);
    setQuery('');
  }

  return (
    <div ref={root} className="relative">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => {
          setActive(0);
          setOpen((o) => !o);
        }}
      >
        <MessagesSquare aria-hidden />
        Respuestas
      </Button>
      {open ? (
        <div
          className="absolute bottom-full left-0 z-30 mb-2 flex w-[min(360px,calc(100vw-48px))] origin-bottom-left flex-col overflow-hidden rounded-lg bg-surface shadow-pop"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              setOpen(false);
            }
          }}
        >
          <div className="flex items-center gap-2 px-3 shadow-[0_1px_0_var(--line)]">
            <Search aria-hidden className="size-3.5 text-ink-3" />
            <input
              autoFocus
              role="combobox"
              aria-label="Buscar respuesta"
              aria-controls={listId}
              aria-expanded
              aria-activedescendant={items[active] ? `${listId}-${active}` : undefined}
              value={query}
              placeholder="Buscar respuesta…"
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setActive((a) => Math.min(a + 1, items.length - 1));
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setActive((a) => Math.max(a - 1, 0));
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  pick(items[active]);
                }
              }}
              className="h-10 flex-1 bg-transparent text-[13.5px] outline-none placeholder:text-ink-3"
            />
          </div>
          <ul
            id={listId}
            role="listbox"
            aria-label="Respuestas"
            className="max-h-[260px] overflow-y-auto p-1"
          >
            {responses.isPending ? (
              <li>
                <OptionsSkeleton />
              </li>
            ) : items.length === 0 ? (
              <li className="px-3 py-2 text-[13px] text-ink-3">
                {query ? 'Ninguna respuesta coincide.' : 'Todavía no hay respuestas guardadas.'}
              </li>
            ) : (
              items.map((item, i) => (
                <li
                  key={item.id}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  onPointerMove={() => setActive(i)}
                  onClick={() => pick(item)}
                  className={cn('cursor-pointer rounded-md px-3 py-2', i === active && 'bg-hover')}
                >
                  <div className="flex items-center gap-2 text-[13.5px] font-medium">
                    <span className="truncate">{item.title}</span>
                    {item.shared ? null : (
                      <span className="shrink-0 text-[11.5px] font-normal text-ink-3">Mía</span>
                    )}
                  </div>
                  <p className="truncate text-[12.5px] text-ink-3">{item.body}</p>
                </li>
              ))
            )}
          </ul>
          <Link
            href="/app/admin/canned"
            className="px-3 py-2 text-[12.5px] text-ink-2 shadow-[0_-1px_0_var(--line)] hover:text-ink"
          >
            Gestionar respuestas
          </Link>
        </div>
      ) : null}
    </div>
  );
}
