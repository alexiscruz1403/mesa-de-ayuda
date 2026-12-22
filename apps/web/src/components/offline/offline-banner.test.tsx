import 'fake-indexeddb/auto';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { clear } from 'idb-keyval';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { resetConnection, startConnection } from '@/lib/offline/connection';
import { closeOutbox, enqueue, flushOutbox, openOutbox } from '@/lib/offline/outbox';
import { deviceStore } from '@/lib/offline/store';
import { OfflineBanner } from './offline-banner';

let stop: () => void;
const goOffline = () => act(() => void window.dispatchEvent(new Event('offline')));

beforeEach(async () => {
  await clear(deviceStore());
  stop = startConnection(async () => {});
  await openOutbox('ana', () => {});
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json(
        { error: { code: 'TICKET_CLOSED', message: 'El ticket está cerrado.', details: [] } },
        { status: 409 },
      ),
    ),
  );
});
afterEach(() => {
  stop();
  act(() => {
    closeOutbox();
    resetConnection();
  });
  vi.unstubAllGlobals();
});

it('shows up without a connection and goes away when it is back', () => {
  render(<OfflineBanner />);
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
  goOffline();
  expect(screen.getByRole('status')).toHaveTextContent('Sin conexión');
  act(() => resetConnection());
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
});

it('counts what is waiting, and explains what could not be sent', async () => {
  render(<OfflineBanner />);
  goOffline();
  await act(() =>
    enqueue({
      id: crypto.randomUUID(),
      kind: 'message',
      number: 7,
      payload: { body: 'Hola', isInternal: false },
    } as Parameters<typeof enqueue>[0]),
  );
  expect(screen.getByRole('button', { name: '1 envío pendiente' })).toBeVisible();

  await act(async () => {
    resetConnection();
    await flushOutbox();
  });
  await waitFor(() =>
    expect(screen.getByRole('status')).toHaveTextContent('No pudimos enviar 1 pendiente'),
  );
  await userEvent.click(screen.getByRole('button', { name: 'Ver' }));
  const dialog = await screen.findByRole('dialog');
  expect(dialog).toHaveTextContent('Hola');
  expect(dialog).toHaveTextContent('El ticket está cerrado.');
});
