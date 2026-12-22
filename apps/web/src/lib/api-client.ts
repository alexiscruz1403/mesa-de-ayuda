import {
  API_PREFIX,
  type ApiErrorDetail,
  type AuthSession,
  apiErrorSchema,
} from '@helpdesk/shared';
import { reportFailure } from './offline/connection';

/** Error answered by the API with the uniform body (SPEC §5.3), or a network failure (status 0). */
export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: ApiErrorDetail[] = [],
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

/** No answer from the API: no network, or a proxy saying that the API is down. */
export function isConnectionError(error: unknown): boolean {
  return error instanceof ApiRequestError && [0, 502, 503, 504].includes(error.status);
}

function networkError(): ApiRequestError {
  reportFailure();
  return new ApiRequestError(0, 'NETWORK_ERROR', 'No pudimos conectar con el servidor.');
}

// ─── Session (access token in memory; the refresh token lives in an httpOnly cookie) ───

let accessToken: string | null = null;
type SessionListener = (session: AuthSession | null) => void;
const listeners = new Set<SessionListener>();

export function setSession(session: AuthSession | null): void {
  accessToken = session?.accessToken ?? null;
  for (const listener of listeners) listener(session);
}

/** Notified every time the session changes (login, refresh, logout, expired). */
export function onSessionChange(listener: SessionListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getAccessToken(): string | null {
  return accessToken;
}

let refreshing: Promise<AuthSession | null> | null = null;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function requestRefresh(attempt = 0): Promise<AuthSession | null> {
  try {
    const session = await apiRequest<AuthSession>('/auth/refresh', { method: 'POST' });
    setSession(session);
    return session;
  } catch (error) {
    // Another tab rotated the token a moment ago: the cookie jar already has the new one.
    if (error instanceof ApiRequestError && error.code === 'REFRESH_RACE' && attempt < 2) {
      await wait(250 * (attempt + 1));
      return requestRefresh(attempt + 1);
    }
    // Only the API can end a session, not a server that is down.
    if (error instanceof ApiRequestError && (error.status === 0 || error.status >= 500)) {
      throw error;
    }
    setSession(null);
    return null;
  }
}

/** Rotates the refresh cookie for a new access token. Concurrent callers share one request. */
export function refreshSession(): Promise<AuthSession | null> {
  refreshing ??= requestRefresh().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

// ─── Requests ───

export interface ApiFetchInit extends Omit<RequestInit, 'body'> {
  /** Sent as JSON. */
  json?: unknown;
  body?: BodyInit;
}

let freshReads = 0;

/** While `run` is pending, reads ask the API to skip its cache (the refresh button). */
export async function withFreshReads<T>(run: () => Promise<T>): Promise<T> {
  freshReads += 1;
  try {
    return await run();
  } finally {
    freshReads -= 1;
  }
}

/** One request without the session retry: the chat widget has its own token and no session. */
export async function apiRequest<T>(path: string, init: ApiFetchInit = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  let res: Response;
  try {
    res = await fetch(`${API_PREFIX}${path}`, {
      credentials: 'same-origin',
      ...rest,
      headers: {
        Accept: 'application/json',
        ...(freshReads > 0 && (rest.method ?? 'GET') === 'GET' && { 'Cache-Control': 'no-cache' }),
        ...(json !== undefined && { 'Content-Type': 'application/json' }),
        ...(accessToken && { Authorization: `Bearer ${accessToken}` }),
        ...headers,
      },
      ...(json !== undefined && { body: JSON.stringify(json) }),
    });
  } catch {
    throw networkError();
  }
  const body: unknown = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status >= 500) reportFailure();
    const parsed = apiErrorSchema.safeParse(body);
    if (parsed.success) {
      const { code, message, details } = parsed.data.error;
      throw new ApiRequestError(res.status, code, message, details);
    }
    throw new ApiRequestError(res.status, 'HTTP_ERROR', 'El servidor respondió con un error.');
  }
  return body as T;
}

/**
 * Fetch against `/api/v1` on the same origin with the access token. On a 401 it refreshes the
 * session once and retries. Throws ApiRequestError on non-2xx answers.
 */
export async function apiFetch<T>(path: string, init?: ApiFetchInit): Promise<T> {
  try {
    return await apiRequest<T>(path, init);
  } catch (error) {
    const retryable =
      error instanceof ApiRequestError && error.status === 401 && !path.startsWith('/auth/');
    if (!retryable) throw error;
    const session = await refreshSession();
    if (!session) throw error;
    return apiRequest<T>(path, init);
  }
}

export interface Download {
  blob: Blob;
  filename: string | null;
}

async function requestFile(path: string): Promise<Download> {
  let res: Response;
  try {
    res = await fetch(`${API_PREFIX}${path}`, {
      credentials: 'same-origin',
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
    });
  } catch {
    throw networkError();
  }
  if (!res.ok) {
    if (res.status >= 500) reportFailure();
    const parsed = apiErrorSchema.safeParse(await res.json().catch(() => null));
    if (parsed.success) {
      const { code, message, details } = parsed.data.error;
      throw new ApiRequestError(res.status, code, message, details);
    }
    throw new ApiRequestError(res.status, 'HTTP_ERROR', 'El servidor respondió con un error.');
  }
  const disposition = res.headers.get('Content-Disposition') ?? '';
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition);
  return { blob: await res.blob(), filename: match?.[1] ? decodeURIComponent(match[1]) : null };
}

/** Downloads a non-JSON answer (a CSV export) with the same session handling as apiFetch. */
export async function apiDownload(path: string): Promise<Download> {
  try {
    return await requestFile(path);
  } catch (error) {
    if (!(error instanceof ApiRequestError && error.status === 401)) throw error;
    const session = await refreshSession();
    if (!session) throw error;
    return requestFile(path);
  }
}

/** Hands a downloaded file to the browser as a regular download. */
export function saveDownload({ blob, filename }: Download, fallback: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename ?? fallback;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
