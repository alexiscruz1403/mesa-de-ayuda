'use client';

import * as Menu from '@radix-ui/react-dropdown-menu';
import { type ComponentProps } from 'react';
import { cn } from '@/lib/utils';

export const DropdownMenu = Menu.Root;
export const DropdownMenuTrigger = Menu.Trigger;

/** Popover of DESIGN §6.5: grows from its trigger. */
export function DropdownMenuContent({
  className,
  sideOffset = 6,
  align = 'end',
  ...props
}: ComponentProps<typeof Menu.Content>) {
  return (
    <Menu.Portal>
      <Menu.Content
        sideOffset={sideOffset}
        align={align}
        className={cn(
          'menu-content z-50 min-w-[200px] rounded-lg bg-surface-pop p-1.5 shadow-pop',
          className,
        )}
        {...props}
      />
    </Menu.Portal>
  );
}

export function DropdownMenuItem({ className, ...props }: ComponentProps<typeof Menu.Item>) {
  return (
    <Menu.Item
      className={cn(
        'flex h-[34px] cursor-pointer items-center gap-2 rounded-sm px-2.5 text-[13.5px] outline-none transition-colors duration-75 select-none',
        'data-highlighted:bg-hover data-disabled:pointer-events-none data-disabled:opacity-50',
        '[&_svg]:size-4 [&_svg]:text-ink-2 [&_svg]:stroke-[1.75]',
        className,
      )}
      {...props}
    />
  );
}

export function DropdownMenuLabel({ className, ...props }: ComponentProps<typeof Menu.Label>) {
  return <Menu.Label className={cn('px-2.5 py-1.5', className)} {...props} />;
}

export function DropdownMenuSeparator({
  className,
  ...props
}: ComponentProps<typeof Menu.Separator>) {
  return <Menu.Separator className={cn('mx-1 my-1.5 h-px bg-line', className)} {...props} />;
}

export const DropdownMenuRadioGroup = Menu.RadioGroup;

export function DropdownMenuRadioItem({
  className,
  children,
  ...props
}: ComponentProps<typeof Menu.RadioItem>) {
  return (
    <Menu.RadioItem
      className={cn(
        'flex h-[34px] cursor-pointer items-center gap-2 rounded-sm px-2.5 text-[13.5px] outline-none transition-colors duration-75 select-none data-highlighted:bg-hover',
        className,
      )}
      {...props}
    >
      {children}
    </Menu.RadioItem>
  );
}
