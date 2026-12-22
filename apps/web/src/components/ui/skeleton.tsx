'use client';

import { type ReactNode, useLayoutEffect, useRef } from 'react';
import { cn } from '@/lib/utils';

/** Grey block with the shape of what is loading (DESIGN §8). */
export function Skeleton({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn('block animate-pulse rounded-md bg-surface-3', className)} />
  );
}

/** Same delay as `.skeleton` in globals.css. */
const DELAY_MS = 300;
/** When the last visible skeleton left, to chain with the next one without a blank gap. */
let lastGone = -Infinity;

/** Fades in what took the place of a skeleton. */
function reveal(parent: Element, before: Set<Element>) {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  for (const child of parent.children) {
    if (before.has(child) || !child.animate) continue;
    if (child.matches('.skeleton') || child.querySelector('.skeleton')) continue;
    if (child.getAnimations().length > 0) continue;
    child.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 150,
      easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
    });
  }
}

/**
 * Wraps the skeletons of one block. It stays invisible for the first 300 ms, so a fast load shows
 * no flash, and what replaces it enters with a short fade (DESIGN §9).
 */
export function SkeletonGroup({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    const parent = element?.parentElement;
    if (!element || !parent) return;
    const mountedAt = performance.now();
    const chained = mountedAt - lastGone < 100;
    if (chained) element.style.animation = 'none';
    const before = new Set(parent.children);
    return () => {
      const now = performance.now();
      if (chained || now - mountedAt > DELAY_MS) lastGone = now;
      // After this commit, when the content is already in place.
      queueMicrotask(() => reveal(parent, before));
    };
  }, []);

  return (
    <div
      ref={ref}
      role="status"
      aria-busy="true"
      aria-label="Cargando"
      className={cn('skeleton', className)}
    >
      {children}
    </div>
  );
}
