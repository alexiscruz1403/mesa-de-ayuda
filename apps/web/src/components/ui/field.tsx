import { CircleAlert } from 'lucide-react';
import { type ComponentProps, type ReactNode, useId } from 'react';
import { cn } from '@/lib/utils';

/** Inputs, selects and textareas: no border, --line-2 ring, accent focus (DESIGN §6.2). */
export const controlClass = cn(
  'w-full rounded-md bg-surface px-3 text-[14px] text-ink shadow-control outline-none',
  'transition-[box-shadow] duration-100 ease-out placeholder:text-ink-3',
  'hover:shadow-control-hover focus-visible:shadow-focus focus-visible:outline-none',
  'disabled:cursor-not-allowed disabled:opacity-50',
  'aria-invalid:shadow-[0_0_0_1px_var(--bad),0_0_0_4px_color-mix(in_srgb,var(--bad)_14%,transparent)]',
);

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return <input className={cn(controlClass, 'h-[38px]', className)} {...props} />;
}

export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return (
    <textarea
      className={cn(controlClass, 'min-h-[96px] py-2 leading-normal', className)}
      {...props}
    />
  );
}

export function Select({ className, children, ...props }: ComponentProps<'select'>) {
  return (
    <select className={cn(controlClass, 'h-[38px] cursor-pointer pr-8', className)} {...props}>
      {children}
    </select>
  );
}

interface FieldProps {
  label: string;
  optional?: boolean;
  hint?: ReactNode;
  error?: string;
  className?: string;
  /** Receives the id and aria props for the control. */
  children: (props: {
    id: string;
    'aria-invalid'?: true;
    'aria-describedby'?: string;
  }) => ReactNode;
}

/** Label above, help or error below (DESIGN §6.2). The error says what to do. */
export function Field({ label, optional, hint, error, className, children }: FieldProps) {
  const id = useId();
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-[13px] font-[550]">
        {label}
        {optional ? <span className="font-normal text-ink-3"> (opcional)</span> : null}
      </label>
      {children({
        id,
        ...(error && { 'aria-invalid': true as const }),
        ...(describedBy && { 'aria-describedby': describedBy }),
      })}
      {error ? (
        <p id={`${id}-error`} className="flex items-center gap-1.5 text-[12.5px] text-bad-ink">
          <CircleAlert aria-hidden className="size-3.5 shrink-0" strokeWidth={1.75} />
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-[12.5px] text-ink-3">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** Native checkbox with its label to the right; the accent paints the tick. */
export function Checkbox({
  label,
  hint,
  className,
  ...props
}: Omit<ComponentProps<'input'>, 'type'> & { label: ReactNode; hint?: ReactNode }) {
  return (
    <label className={cn('flex cursor-pointer items-start gap-2.5 text-[13.5px]', className)}>
      <input
        type="checkbox"
        className="mt-[3px] size-4 shrink-0 cursor-pointer accent-[var(--accent)] disabled:cursor-not-allowed"
        {...props}
      />
      <span>
        {label}
        {hint ? <span className="block text-[12.5px] text-ink-3">{hint}</span> : null}
      </span>
    </label>
  );
}
