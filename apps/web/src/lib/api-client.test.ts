import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError, apiFetch } from './api-client';

function mockFetch(impl: () => Promise<Response>) {
  vi.stubGlobal('fetch', vi.fn(impl));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('apiFetch', () => {
  it('prefixes the path with /api/v1 and returns the JSON body', async () => {
    mockFetch(async () => Response.json({ status: 'ok' }));
    await expect(apiFetch('/health')).resolves.toEqual({ status: 'ok' });
    expect(fetch).toHaveBeenCalledWith('/api/v1/health', expect.anything());
  });

  it('throws the uniform API error', async () => {
    mockFetch(async () =>
      Response.json(
        { error: { code: 'TICKET_NOT_FOUND', message: 'Ticket no encontrado', details: [] } },
        { status: 404 },
      ),
    );
    await expect(apiFetch('/tickets/1')).rejects.toMatchObject({
      status: 404,
      code: 'TICKET_NOT_FOUND',
      message: 'Ticket no encontrado',
    });
  });

  it('reports a network failure with status 0', async () => {
    mockFetch(() => Promise.reject(new TypeError('Failed to fetch')));
    const error = await apiFetch('/health').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect((error as ApiRequestError).status).toBe(0);
  });
});
