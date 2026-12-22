'use client';

import { SlidingThumb } from '@/components/ui/sliding-thumb';
import { cn } from '@/lib/utils';

interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
}

/** Segmented control (DESIGN §6.2): --surface-3 track, active option on --surface. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
}: SegmentedProps<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="relative grid grid-flow-col auto-cols-fr gap-1 rounded-[10px] bg-surface-3 p-1"
    >
      <SlidingThumb
        index={options.findIndex((option) => option.value === value)}
        count={options.length}
      />
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            onClick={() => onChange(option.value)}
            className={cn(
              'relative h-[30px] cursor-pointer rounded-[7px] text-[13px] font-medium transition-colors duration-150 disabled:cursor-not-allowed',
              active ? 'text-ink' : 'text-ink-2 hover:text-ink',
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
