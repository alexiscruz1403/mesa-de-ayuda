import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiRequestError,
  apiDownload,
  apiFetch,
  getAccessToken,
  refreshSession,
  setSession,
} from './api-client';

const session = (token: string) => ({
  accessToken: token,
  user: {
    id: '00000000-0000-4000-8000-000000000001',
    kind: 'staff' as const,
    email: 'a@b.c',
    fullName: 'A B',
    role: 'agent' as const,
    avatarUrl: null,
  },
  permissions: [],
});

const apiError = (status: number, code: string) =>
  Response.json({ error: { code, message: code, details: [] } }, { status });

function mockFetch(impl: (url: string, init?: RequestInit) => Promise<Response>) {
  const fn = vi.fn(impl);
  vi.stubGlobal('fetch', fn);
  return fn;
}

beforeEach(() => setSession(null));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('apiFetch', () => {
  it('prefixes the path with /api/v1 and returns the JSON body', async () => {
    mockFetch(async () => Response.json({ status: 'ok' }));
    await expect(apiFetch('/health')).resolves.toEqual({ status: 'ok' });
    expect(fetch).toHaveBeenCalledWith('/api/v1/health', expect.anything());
  });

  it('sends the access token and JSON bodies', async () => {
    setSession(session('tok-1'));
    const fn = mockFetch(async () => new Response(null, { status: 204 }));
    await expect(apiFetch('/users', { method: 'POST', json: { a: 1 } })).resolves.toBeNull();
    const init = fn.mock.calls[0]![1]!;
    expect(init.headers).toMatchObject({
      Authorization: 'Bearer tok-1',
      'Content-Type': 'application/json',
    });
    expect(init.body).toBe('{"a":1}');
  });

  it('throws the uniform API error', async () => {
    mockFetch(async () => apiError(404, 'TICKET_NOT_FOUND'));
    await expect(apiFetch('/tickets/1')).rejects.toMatchObject({
      status: 404,
      code: 'TICKET_NOT_FOUND',
    });
  });

  it('reports a network failure with status 0', async () => {
    mockFetch(() => Promise.reject(new TypeError('Failed to fetch')));
    const error = await apiFetch('/health').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect((error as ApiRequestError).status).toBe(0);
  });

  it('refreshes once on 401 and retries with the new token', async () => {
    setSession(session('old'));
    const fn = mockFetch(async (url, init) => {
      if (url.endsWith('/auth/refresh')) return Response.json(session('new'));
      const auth = (init?.headers as Record<string, string>).Authorization;
      return auth === 'Bearer new' ? Response.json({ ok: true }) : apiError(401, 'TOKEN_EXPIRED');
    });
    await expect(apiFetch('/users')).resolves.toEqual({ ok: true });
    expect(getAccessToken()).toBe('new');
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('clears the session when the refresh fails', async () => {
    setSession(session('old'));
    mockFetch(async () => apiError(401, 'SESSION_EXPIRED'));
    await expect(apiFetch('/users')).rejects.toMatchObject({ status: 401 });
    expect(getAccessToken()).toBeNull();
  });
});

describe('refreshSession', () => {
  it('shares one request between concurrent callers', async () => {
    const fn = mockFetch(async () => Response.json(session('t')));
    await Promise.all([refreshSession(), refreshSession(), refreshSession()]);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('retries after losing a refresh race with another tab', async () => {
    let calls = 0;
    mockFetch(async () =>
      ++calls === 1 ? apiError(401, 'REFRESH_RACE') : Response.json(session('t2')),
    );
    await expect(refreshSession()).resolves.toMatchObject({ accessToken: 't2' });
  });
});

describe('apiDownload', () => {
  it('returns the body as a blob with the attachment filename', async () => {
    setSession(session('tok'));
    const fn = mockFetch(
      async () =>
        new Response('a,b\r\n', {
          headers: {
            'Content-Type': 'text/csv',
            'Content-Disposition': 'attachment; filename=tickets_2026-01-01_2026-01-31.csv',
          },
        }),
    );
    const file = await apiDownload('/reports/export.csv?from=x');
    expect(file.filename).toBe('tickets_2026-01-01_2026-01-31.csv');
    expect(await file.blob.text()).toBe('a,b\r\n');
    expect(fn.mock.calls[0]![1]!.headers).toMatchObject({ Authorization: 'Bearer tok' });
  });

  it('refreshes on 401 and throws the uniform error otherwise', async () => {
    setSession(session('old'));
    mockFetch(async (url, init) => {
      if (url.endsWith('/auth/refresh')) return Response.json(session('new'));
      const auth = (init?.headers as Record<string, string>).Authorization;
      return auth === 'Bearer new' ? apiError(403, 'FORBIDDEN') : apiError(401, 'TOKEN_EXPIRED');
    });
    await expect(apiDownload('/reports/export.csv')).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });
  });
});
