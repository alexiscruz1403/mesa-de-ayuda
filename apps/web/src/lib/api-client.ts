import {
  API_PREFIX,
  type ApiErrorDetail,
  type AuthSession,
  apiErrorSchema,
} from '@helpdesk/shared';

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
    const session = await request<AuthSession>('/auth/refresh', { method: 'POST' });
    setSession(session);
    return session;
  } catch (error) {
    // Another tab rotated the token a moment ago: the cookie jar already has the new one.
    if (error instanceof ApiRequestError && error.code === 'REFRESH_RACE' && attempt < 2) {
      await wait(250 * (attempt + 1));
      return requestRefresh(attempt + 1);
    }
    if (error instanceof ApiRequestError && error.status === 0) throw error;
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

async function request<T>(path: string, init: ApiFetchInit = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  let res: Response;
  try {
    res = await fetch(`${API_PREFIX}${path}`, {
      credentials: 'same-origin',
      ...rest,
      headers: {
        Accept: 'application/json',
        ...(json !== undefined && { 'Content-Type': 'application/json' }),
        ...(accessToken && { Authorization: `Bearer ${accessToken}` }),
        ...headers,
      },
      ...(json !== undefined && { body: JSON.stringify(json) }),
    });
  } catch {
    throw new ApiRequestError(0, 'NETWORK_ERROR', 'No pudimos conectar con el servidor.');
  }
  const body: unknown = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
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
    return await request<T>(path, init);
  } catch (error) {
    const retryable =
      error instanceof ApiRequestError && error.status === 401 && !path.startsWith('/auth/');
    if (!retryable) throw error;
    const session = await refreshSession();
    if (!session) throw error;
    return request<T>(path, init);
  }
}
