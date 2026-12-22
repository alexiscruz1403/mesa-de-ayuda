import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from '@/lib/api-client';
import { RefreshButton } from './refresh-button';
import { TooltipProvider } from './tooltip';

const cacheControl = (init?: RequestInit) => new Headers(init?.headers).get('Cache-Control');

function Screen() {
  const query = useQuery({ queryKey: ['things'], queryFn: () => apiFetch<number>('/things') });
  return (
    <>
      <RefreshButton keys={[['things']]} />
      <p>Total: {query.data}</p>
    </>
  );
}

function setup(answers: Response[]) {
  const fetch = vi.fn<typeof globalThis.fetch>(() => Promise.resolve(answers.shift()!));
  vi.stubGlobal('fetch', fetch);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <Screen />
      </TooltipProvider>
    </QueryClientProvider>,
  );
  return fetch;
}

afterEach(() => vi.unstubAllGlobals());

describe('RefreshButton', () => {
  it('asks again skipping the server cache, and only while it refreshes', async () => {
    const fetch = setup([Response.json(1), Response.json(2), Response.json(3)]);
    await screen.findByText('Total: 1');
    expect(cacheControl(fetch.mock.calls[0]?.[1])).toBeNull();

    const button = screen.getByRole('button', { name: 'Actualizar' });
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-busy', 'true');
    await screen.findByText('Total: 2');
    expect(cacheControl(fetch.mock.calls[1]?.[1])).toBe('no-cache');
    await waitFor(() => expect(button).toHaveAttribute('aria-busy', 'false'));

    await apiFetch('/other');
    expect(cacheControl(fetch.mock.calls[2]?.[1])).toBeNull();
  });

  it('keeps the data on screen and says so when it fails', async () => {
    const error = vi.spyOn(toast, 'error');
    setup([Response.json(1), new Response(null, { status: 500 })]);
    await screen.findByText('Total: 1');
    await userEvent.click(screen.getByRole('button', { name: 'Actualizar' }));
    await waitFor(() => expect(error).toHaveBeenCalledOnce());
    expect(screen.getByText('Total: 1')).toBeInTheDocument();
  });
});
