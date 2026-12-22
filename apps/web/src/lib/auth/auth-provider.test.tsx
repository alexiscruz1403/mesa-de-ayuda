import 'fake-indexeddb/auto';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { keys, set } from 'idb-keyval';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setSession } from '@/lib/api-client';
import { deviceStore } from '@/lib/offline/store';
import { AuthProvider, useSession } from './auth-provider';

const user = {
  id: '00000000-0000-4000-8000-000000000001',
  kind: 'staff' as const,
  email: 'a@b.c',
  fullName: 'Ana B',
  role: 'agent' as const,
  avatarUrl: null,
};
const KEY = 'helpdesk:session';
const DAY = 24 * 60 * 60 * 1000;
const saveCopy = (age = 0) =>
  localStorage.setItem(
    KEY,
    JSON.stringify({ user, permissions: ['tickets:read:team'], savedAt: Date.now() - age }),
  );

function Probe() {
  const { status, user: current, logout } = useSession();
  return (
    <button onClick={() => void logout()}>
      {status} {current?.fullName}
    </button>
  );
}
const show = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthProvider>
        <Probe />
      </AuthProvider>
    </QueryClientProvider>,
  );
const answer = (reply: () => Promise<Response>) => vi.stubGlobal('fetch', vi.fn(reply));

beforeEach(() => {
  localStorage.clear();
  setSession(null);
});
afterEach(() => vi.unstubAllGlobals());

it('opens with the saved session when there is no network', async () => {
  saveCopy();
  answer(() => Promise.reject(new TypeError('Failed to fetch')));
  show();
  expect(await screen.findByText('authenticated Ana B')).toBeVisible();
});

it('does not sign out because the server is failing', async () => {
  saveCopy();
  answer(async () => new Response('Bad gateway', { status: 502 }));
  show();
  expect(await screen.findByText('authenticated Ana B')).toBeVisible();
  expect(localStorage.getItem(KEY)).not.toBeNull();
});

it('asks to sign in when the copy is older than the session', async () => {
  saveCopy(8 * DAY);
  answer(() => Promise.reject(new TypeError('Failed to fetch')));
  show();
  expect(await screen.findByText('anonymous')).toBeVisible();
});

it('forgets the copy when the API ends the session', async () => {
  saveCopy();
  answer(async () =>
    Response.json({ error: { code: 'X', message: 'X', details: [] } }, { status: 401 }),
  );
  show();
  expect(await screen.findByText('anonymous')).toBeVisible();
  expect(localStorage.getItem(KEY)).toBeNull();
});

it('never saves the token, and leaves nothing after signing out', async () => {
  answer(async () => Response.json({ accessToken: 'secreto', user, permissions: [] }));
  show();
  const button = await screen.findByText('authenticated Ana B');
  expect(localStorage.getItem(KEY)).toContain('Ana B');
  expect(localStorage.getItem(KEY)).not.toContain('secreto');

  await set(`cache:${user.id}`, {}, deviceStore());
  await set(`outbox:${user.id}:1`, {}, deviceStore());
  await userEvent.click(button);
  expect(await screen.findByText('signed-out')).toBeVisible();
  await vi.waitFor(async () => expect(await keys(deviceStore())).toEqual([]));
  expect(localStorage.getItem(KEY)).toBeNull();
});
