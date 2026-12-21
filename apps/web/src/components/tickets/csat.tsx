import { Star } from 'lucide-react';
import { cn } from '@/lib/utils';

export const csatLabels = ['Muy mala', 'Mala', 'Regular', 'Buena', 'Excelente'] as const;

/** Read-only rating: five stars, the first `rating` filled. */
export function CsatStars({ rating, className }: { rating: number; className?: string }) {
  return (
    <span
      role="img"
      aria-label={`${rating} de 5 (${csatLabels[rating - 1] ?? ''})`}
      className={cn('inline-flex items-center gap-0.5', className)}
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          aria-hidden
          strokeWidth={1.75}
          className={cn('size-3.5', n <= rating ? 'fill-warn text-warn' : 'text-line-2')}
        />
      ))}
    </span>
  );
}
