'use client';

import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import { type ComponentProps, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** First tooltip waits 300 ms; the following ones open without delay (DESIGN §5.1). */
export function TooltipProvider({ children }: { children: ReactNode }) {
  return (
    <TooltipPrimitive.Provider delayDuration={300} skipDelayDuration={400}>
      {children}
    </TooltipPrimitive.Provider>
  );
}

interface TooltipProps extends Omit<ComponentProps<typeof TooltipPrimitive.Content>, 'content'> {
  label: ReactNode;
  children: ReactNode;
}

export function Tooltip({ label, children, className, side = 'right', ...props }: TooltipProps) {
  return (
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side={side}
          sideOffset={8}
          className={cn(
            'tooltip z-50 rounded-sm bg-ink px-2 py-1 text-[12.5px] font-medium text-bg shadow-pop',
            className,
          )}
          {...props}
        >
          {label}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}
