import { Slot } from '@radix-ui/react-slot';
import { type VariantProps, cva } from 'class-variance-authority';
import { LoaderCircle } from 'lucide-react';
import { type ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** Buttons from docs/DESIGN.md §6.1. One primary action per view. */
const buttonVariants = cva(
  [
    'inline-flex shrink-0 cursor-pointer items-center justify-center gap-[7px] whitespace-nowrap rounded-md font-medium tracking-[-0.005em] select-none',
    'transition-[background-color,box-shadow,color,transform] duration-150 ease-out',
    'active:not-disabled:scale-[.97] active:not-disabled:duration-160',
    'disabled:cursor-not-allowed disabled:opacity-50',
    '[&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:stroke-[1.75]',
  ],
  {
    variants: {
      variant: {
        primary: 'bg-accent text-on-accent shadow-primary',
        secondary:
          'bg-surface text-ink shadow-control hover:not-disabled:bg-surface-2 hover:not-disabled:shadow-control-hover',
        ghost: 'text-ink-2 hover:not-disabled:bg-hover hover:not-disabled:text-ink',
        danger: 'bg-bad text-white hover:not-disabled:brightness-105',
      },
      size: {
        sm: 'h-[30px] px-3 text-[13px] [&_svg]:size-3.5',
        md: 'h-[34px] px-3.5 text-[13.5px]',
        block: 'h-[42px] w-full px-4 text-[14px]',
        icon: 'size-[34px] p-0',
        'icon-sm': 'size-[30px] rounded-sm p-0 [&_svg]:size-3.5',
      },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
);

export interface ButtonProps extends ComponentProps<'button'>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  /** Shows a spinner instead of the icon and disables the button. Pass the gerund as children. */
  loading?: boolean;
}

export function Button({
  className,
  variant,
  size,
  asChild = false,
  loading = false,
  disabled,
  children,
  ...props
}: ButtonProps) {
  if (asChild) {
    return (
      <Slot className={cn(buttonVariants({ variant, size }), className)} {...props}>
        {children}
      </Slot>
    );
  }
  return (
    <button
      className={cn(buttonVariants({ variant, size }), className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? <LoaderCircle aria-hidden className="animate-spin" /> : null}
      {children}
    </button>
  );
}

export { buttonVariants };
