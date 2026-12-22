'use client';

import { type RefObject, useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import type { FieldValues, UseFormReturn } from 'react-hook-form';

export interface UnsavedOptions {
  dirty: boolean;
  /**
   * Saves and answers whether it is fine to go on. `false` leaves the person where they are (a
   * validation or server error). Without it the warning does not offer to save.
   */
  onSave?: () => Promise<boolean>;
  /** Drops the changes. It has to leave the form clean or close it. */
  onDiscard?: () => void;
  /** Text of the save button, when saving means something more specific ("Crear ticket"). */
  saveLabel?: string;
}

export type UnsavedGuard = RefObject<UnsavedOptions>;

interface UnsavedState {
  /** Forms with changes; the last one is on top (a dialog over a page). */
  guards: readonly UnsavedGuard[];
  /** The open warning: which form raised it and how to go on. */
  pending: { guard: UnsavedGuard; proceed: () => void } | null;
}

const initial: UnsavedState = { guards: [], pending: null };
let state = initial;
const listeners = new Set<() => void>();

function setState(patch: Partial<UnsavedState>) {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function usePendingLeave() {
  return useSyncExternalStore(
    subscribe,
    () => state.pending,
    () => null,
  );
}

export const closePending = () => setState({ pending: null });
export const resetUnsaved = () => setState(initial);
export const hasUnsavedChanges = () => state.guards.length > 0;

export function releaseGuard(guard: UnsavedGuard) {
  setState({ guards: state.guards.filter((g) => g !== guard) });
}

/**
 * Runs `action` when nothing would be lost; otherwise it asks first. With `only` it looks at a
 * single form (closing a dialog does not ask about the page behind it).
 */
export function requestLeave(action: () => void, only?: UnsavedGuard) {
  const guard = only ? state.guards.find((g) => g === only) : state.guards.at(-1);
  if (!guard) {
    action();
    return;
  }
  setState({ pending: { guard, proceed: () => requestLeave(action, only) } });
}

/**
 * Registers a form while it has unsaved changes. Returns `leave(action)`, for whatever closes this
 * form in particular (X, Esc or a click outside a dialog).
 */
export function useUnsavedGuard(options: UnsavedOptions) {
  const guard = useRef(options);
  const { dirty } = options;

  useEffect(() => {
    guard.current = options;
  });

  useEffect(() => {
    if (!dirty) return;
    setState({ guards: [...state.guards, guard] });
    return () => {
      releaseGuard(guard);
      if (state.pending?.guard === guard) closePending();
    };
  }, [dirty]);

  return useCallback((action: () => void) => requestLeave(action, guard), []);
}

/** `useUnsavedGuard` for React Hook Form: saves only when the form validates and `save` resolves. */
export function useFormGuard<In extends FieldValues, Out>(
  form: UseFormReturn<In, unknown, Out>,
  {
    active = true,
    alsoDirty = false,
    save,
    onDiscard,
    saveLabel,
  }: {
    /** For dialogs: whether it is open. */
    active?: boolean;
    /** Changes kept outside the form (picked files). */
    alsoDirty?: boolean;
    /** Rejects when it could not save. Resolves `false` to stay even though it saved. */
    save?: (values: Out) => Promise<unknown>;
    onDiscard?: () => void;
    saveLabel?: string;
  },
) {
  return useUnsavedGuard({
    dirty: active && (form.formState.isDirty || alsoDirty),
    saveLabel,
    onDiscard: onDiscard ?? (() => form.reset()),
    onSave: save
      ? async () => {
          let saved = false;
          await form.handleSubmit(async (values) => {
            // The mutation already shows its error on the form.
            saved = await save(values as Out).then(
              (result) => result !== false,
              () => false,
            );
          })();
          return saved;
        }
      : undefined,
  });
}
