/**
 * Background of the active option in a control with equal columns (grid, p-1 and gap-1). It slides
 * with `transform` only, so it can change its mind halfway.
 */
export function SlidingThumb({ index, count }: { index: number; count: number }) {
  if (index < 0) return null;
  return (
    <span
      aria-hidden
      className="absolute inset-y-1 left-1 rounded-[7px] bg-surface shadow-ring transition-transform duration-200 ease-out"
      style={{
        width: `calc((100% - 8px - ${(count - 1) * 4}px) / ${count})`,
        transform: `translateX(calc(${index} * (100% + 4px)))`,
      }}
    />
  );
}
