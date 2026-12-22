'use client';

import type { TicketDetail } from '@helpdesk/shared';
import { Star } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/field';
import { apiFetch } from '@/lib/api-client';
import { useOffline } from '@/lib/offline/connection';
import { cn } from '@/lib/utils';
import { CsatStars, csatLabels } from './csat';
import { useTicketMutation } from './use-ticket';

/** «¿Cómo te atendimos?» (RF-19): once per resolved or closed ticket. */
export function CsatCard({ ticket }: { ticket: TicketDetail }) {
  const offline = useOffline();
  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);
  const [comment, setComment] = useState('');
  const rate = useTicketMutation(
    ticket.number,
    () =>
      apiFetch<TicketDetail>(`/tickets/${ticket.number}/csat`, {
        method: 'POST',
        json: { rating, ...(comment.trim() && { comment: comment.trim() }) },
      }),
    () => '¡Gracias por tu opinión!',
  );

  if (ticket.csat) {
    return (
      <section className="flex flex-col gap-1.5 rounded-lg bg-surface p-5 shadow-ring">
        <h2 className="text-[14px] font-semibold">Tu calificación</h2>
        <p className="flex items-center gap-2 text-[13.5px] text-ink-2">
          <CsatStars rating={ticket.csat.rating} />
          {csatLabels[ticket.csat.rating - 1]}
        </p>
        {ticket.csat.comment ? (
          <p className="text-[13.5px] break-words whitespace-pre-wrap text-ink-2">
            “{ticket.csat.comment}”
          </p>
        ) : null}
      </section>
    );
  }

  const shown = hover || rating;
  return (
    <section
      aria-labelledby={`csat-${ticket.id}`}
      className="flex flex-col gap-3 rounded-lg bg-surface p-5 shadow-ring"
    >
      <div>
        <h2 id={`csat-${ticket.id}`} className="text-[14px] font-semibold">
          ¿Cómo te atendimos?
        </h2>
        <p className="mt-0.5 text-[13px] text-ink-3">
          Tu respuesta nos ayuda a mejorar. Lleva unos segundos.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <div
          role="radiogroup"
          aria-label="Calificación"
          className="flex gap-1"
          onPointerLeave={() => setHover(0)}
        >
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={rating === n}
              aria-label={`${n} de 5: ${csatLabels[n - 1]}`}
              onClick={() => setRating(n)}
              onPointerEnter={() => setHover(n)}
              className="grid size-10 place-items-center rounded-md transition-[background-color,scale] duration-100 hover:bg-hover focus-visible:shadow-focus focus-visible:outline-none active:scale-[0.94]"
            >
              <Star
                aria-hidden
                strokeWidth={1.5}
                className={cn(
                  'size-6 transition-colors duration-100',
                  n <= shown ? 'fill-warn text-warn' : 'text-line-2',
                )}
              />
            </button>
          ))}
        </div>
        <span className="min-w-[72px] text-[13px] text-ink-2" aria-live="polite">
          {shown ? csatLabels[shown - 1] : ''}
        </span>
      </div>
      {rating > 0 ? (
        <>
          <label className="sr-only" htmlFor={`csat-comment-${ticket.id}`}>
            Comentario
          </label>
          <Textarea
            id={`csat-comment-${ticket.id}`}
            rows={3}
            maxLength={1000}
            value={comment}
            placeholder="¿Querés contarnos algo más? (opcional)"
            onChange={(e) => setComment(e.target.value)}
          />
          <div>
            <Button
              disabled={offline}
              loading={rate.isPending}
              onClick={() => rate.mutate(undefined)}
            >
              {rate.isPending ? 'Enviando…' : 'Enviar calificación'}
            </Button>
          </div>
        </>
      ) : null}
    </section>
  );
}
