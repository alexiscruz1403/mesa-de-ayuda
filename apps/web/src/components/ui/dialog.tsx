'use client';

import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Button } from './button';

interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  /** Actions, secondary first and primary last (DESIGN §6.6). */
  footer?: ReactNode;
  footerClassName?: string;
  size?: 'lg' | 'md' | 'sm';
  role?: 'dialog' | 'alertdialog';
  /** Over another open dialog. */
  elevated?: boolean;
}

/** Modal of DESIGN §6.6: 520 px (420 small, 720 for builders), radius 16, footer on --surface-2. */
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  footerClassName,
  size = 'md',
  role = 'dialog',
  elevated = false,
}: DialogProps) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          className={cn(
            'dialog-overlay fixed inset-0 bg-backdrop backdrop-blur-[2px]',
            elevated ? 'z-[60]' : 'z-40',
          )}
        />
        <DialogPrimitive.Content
          role={role}
          className={cn(
            'dialog-content fixed top-1/2 left-1/2 flex max-h-[calc(100dvh-32px)] w-[calc(100vw-24px)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl bg-surface shadow-modal',
            size === 'lg' ? 'max-w-[720px]' : size === 'md' ? 'max-w-[520px]' : 'max-w-[420px]',
            elevated ? 'z-[70]' : 'z-50',
          )}
        >
          <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3">
            <div>
              <DialogPrimitive.Title className="text-[17px] font-semibold tracking-[-0.015em]">
                {title}
              </DialogPrimitive.Title>
              {description ? (
                <DialogPrimitive.Description className="mt-1 text-[13.5px] text-ink-2">
                  {description}
                </DialogPrimitive.Description>
              ) : (
                <DialogPrimitive.Description className="sr-only">
                  {title}
                </DialogPrimitive.Description>
              )}
            </div>
            {/* An alert is answered with its buttons; the focus starts on the first one. */}
            {role === 'dialog' ? (
              <DialogPrimitive.Close asChild>
                <Button variant="ghost" size="icon-sm" aria-label="Cerrar">
                  <X />
                </Button>
              </DialogPrimitive.Close>
            ) : null}
          </div>
          {children ? (
            <div className="max-h-[70vh] overflow-y-auto px-5 pb-5">{children}</div>
          ) : null}
          {footer ? (
            <div
              className={cn(
                'flex justify-end gap-2 bg-surface-2 px-5 py-3 shadow-[0_-1px_0_var(--line)]',
                footerClassName,
              )}
            >
              {footer}
            </div>
          ) : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
