import { type AuthSession, meResponseSchema } from '@helpdesk/shared';
import { SAVED_MAX_AGE_MS } from './store';

const KEY = 'helpdesk:session';

/** Who was signed in and what they can do. Never the token: the API still asks for one. */
export type SavedSession = Omit<AuthSession, 'accessToken'>;

export function saveSession({ user, permissions }: SavedSession) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ user, permissions, savedAt: Date.now() }));
  } catch {
    // Storage blocked: the app will not open without a connection.
  }
}

export function readSavedSession(): SavedSession | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { savedAt?: number } | null;
    if (!saved?.savedAt || Date.now() - saved.savedAt > SAVED_MAX_AGE_MS) return null;
    return meResponseSchema.parse(saved);
  } catch {
    return null;
  }
}

export function clearSavedSession() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Storage blocked: there was nothing saved.
  }
}
