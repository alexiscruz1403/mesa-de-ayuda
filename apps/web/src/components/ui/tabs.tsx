'use client';

import { type KeyboardEvent, type ReactNode, useLayoutEffect, useRef } from 'react';
import { cn } from '@/lib/utils';

export interface TabItem<T extends string> {
  value: T;
  label: ReactNode;
}

/** Keyboard actions answer at once, without motion (DESIGN §9.2). */
const usingKeyboard = () => !!document.activeElement?.matches('[role="tab"]:focus-visible');

interface TabsProps<T extends string> {
  /** Prefix of the tab and panel ids; the same one goes to `TabPanel`. */
  id: string;
  label: string;
  value: T;
  items: readonly TabItem<T>[];
  onChange: (value: T) => void;
  className?: string;
}

/** Tabs with an underline that slides to the active one (DESIGN §6.2, §9). */
export function Tabs<T extends string>({
  id,
  label,
  value,
  items,
  onChange,
  className,
}: TabsProps<T>) {
  const list = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLSpanElement>(null);

  // Measured instead of computed: the labels carry counters that change their width. It only slides
  // when the tab changes; on the first paint or when a counter grows it is placed at once.
  const placedFor = useRef<T | null>(null);
  useLayoutEffect(() => {
    const element = list.current;
    if (!element) return;
    const place = (slide: boolean) => {
      const active = element.querySelector<HTMLElement>('[aria-selected="true"]');
      const bar = line.current;
      if (!active || !bar) return;
      bar.style.transitionDuration = slide ? '' : '0s';
      bar.style.transform = `translateX(${active.offsetLeft}px) scaleX(${active.offsetWidth})`;
    };
    place(placedFor.current !== null && placedFor.current !== value && !usingKeyboard());
    placedFor.current = value;
    if (typeof ResizeObserver === 'undefined') return;
    // It always fires once when it starts observing: that one must not cut the slide.
    let started = false;
    const observer = new ResizeObserver(() => {
      if (started) place(false);
      started = true;
    });
    for (const tab of element.querySelectorAll('[role="tab"]')) observer.observe(tab);
    return () => observer.disconnect();
  }, [value, items.length]);

  function onKeyDown(event: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const index = items.findIndex((item) => item.value === value);
    const next = items[(index + step + items.length) % items.length];
    if (!next) return;
    onChange(next.value);
    document.getElementById(`${id}-tab-${next.value}`)?.focus();
  }

  return (
    <div
      ref={list}
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={cn(
        'relative flex gap-5 overflow-x-auto overflow-y-hidden shadow-[0_-1px_0_var(--line)_inset]',
        className,
      )}
    >
      {items.map((item) => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            id={`${id}-tab-${item.value}`}
            aria-selected={active}
            aria-controls={`${id}-panel`}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(item.value)}
            className={cn(
              'flex h-9 shrink-0 cursor-pointer items-center gap-1.5 text-[13.5px] font-medium transition-colors duration-100 focus-visible:-outline-offset-2',
              active ? 'text-ink' : 'text-ink-2 hover:text-ink',
            )}
          >
            {item.label}
          </button>
        );
      })}
      <span
        ref={line}
        aria-hidden
        className="absolute bottom-0 left-0 h-[1.5px] w-px origin-left bg-ink transition-transform duration-200 ease-io"
      />
    </div>
  );
}

/** The content of the active tab; it fades in when the tab changes, not on the first load. */
export function TabPanel({
  id,
  value,
  className,
  children,
}: {
  id: string;
  value: string;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const previous = useRef(value);
  useLayoutEffect(() => {
    if (previous.current === value) return;
    previous.current = value;
    if (usingKeyboard()) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    ref.current?.animate?.([{ opacity: 0 }, { opacity: 1 }], {
      duration: 150,
      easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
    });
  }, [value]);
  return (
    <div
      ref={ref}
      role="tabpanel"
      id={`${id}-panel`}
      aria-labelledby={`${id}-tab-${value}`}
      className={className}
    >
      {children}
    </div>
  );
}
