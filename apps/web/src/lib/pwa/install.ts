'use client';

import type { Role } from '@helpdesk/shared';
import { useSyncExternalStore } from 'react';

/** Not in the DOM types: only Chromium browsers have it. */
export interface InstallPromptEvent extends Event {
  prompt: () => Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/** `prompt`: the browser can install it now. `ios`: only by hand, from the share menu. */
export type InstallMode = 'prompt' | 'ios' | null;

const DISMISS_MS = 30 * 24 * 60 * 60 * 1000;
const dismissKey = (role: Role) => `helpdesk:install-dismissed:${role}`;

interface InstallState {
  prompt: InstallPromptEvent | null;
  /** The role whose manifest is linked: the saved prompt installs that app. */
  role: Role | null;
  /** The steps for iPhone and iPad are open. */
  guideOpen: boolean;
}

const initial: InstallState = { prompt: null, role: null, guideOpen: false };
let state = initial;
/** Also in memory, in case the browser blocks the storage. */
let dismissed = new Map<Role, number>();
const listeners = new Set<() => void>();

function setState(patch: Partial<InstallState>) {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// From the first load: the browser announces it once, maybe before the banner is on screen.
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    // Without this, Chrome on Android also shows its own banner.
    event.preventDefault();
    setState({ prompt: event as InstallPromptEvent });
  });
  window.addEventListener('appinstalled', () => setState({ prompt: null }));
}

export function resetInstall() {
  dismissed = new Map();
  setState(initial);
}

/** Call it when the linked manifest changes: a prompt for another role installs the wrong app. */
export function setInstallRole(role: Role) {
  if (state.role === role) return;
  setState({ role, prompt: state.role ? null : state.prompt });
}

function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as { standalone?: boolean }).standalone === true
  );
}

function isIos(): boolean {
  // iPadOS says it is a Mac, but no Mac has a touch screen.
  return (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1)
  );
}

function getMode(): InstallMode {
  if (isStandalone()) return null;
  if (state.prompt) return 'prompt';
  return isIos() ? 'ios' : null;
}

function isDismissed(role: Role): boolean {
  let at = dismissed.get(role) ?? 0;
  try {
    at = Math.max(at, Number(localStorage.getItem(dismissKey(role))) || 0);
  } catch {
    // Storage blocked: only the copy in memory counts.
  }
  return Date.now() - at < DISMISS_MS;
}

/** Hides the banner of this role for 30 days on this device. */
export function dismissInstall(role: Role) {
  const now = Date.now();
  dismissed.set(role, now);
  try {
    localStorage.setItem(dismissKey(role), String(now));
  } catch {
    // Storage blocked: it stays hidden until the next load.
  }
  setState({});
}

/** Opens the browser's installer (or the steps on iOS). Resolves true once the person accepts. */
export async function install(role: Role): Promise<boolean> {
  const { prompt } = state;
  if (!prompt) {
    setState({ guideOpen: true });
    return false;
  }
  // Each event can only be used once.
  setState({ prompt: null });
  const { outcome } = await prompt.prompt();
  if (outcome === 'dismissed') dismissInstall(role);
  return outcome === 'accepted';
}

export const closeInstallGuide = () => setState({ guideOpen: false });

export function useInstallMode(): InstallMode {
  return useSyncExternalStore(subscribe, getMode, () => null);
}

export function useInstallDismissed(role: Role): boolean {
  return useSyncExternalStore(
    subscribe,
    () => isDismissed(role),
    () => true,
  );
}

export function useInstallGuideOpen(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => state.guideOpen,
    () => false,
  );
}
