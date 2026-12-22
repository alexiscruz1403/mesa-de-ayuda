import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { requestLeave, resetUnsaved, useFormGuard, useUnsavedGuard } from '@/lib/unsaved';
import { UnsavedDialog } from './unsaved-dialog';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

const TITLE = 'Tenés cambios sin guardar';

function Form({ onSave, visit }: { onSave?: () => Promise<boolean>; visit: () => void }) {
  const [text, setText] = useState('');
  useUnsavedGuard({ dirty: text !== '', onSave, onDiscard: () => setText('') });
  return (
    <>
      <UnsavedDialog />
      <input aria-label="Nombre" value={text} onChange={(e) => setText(e.target.value)} />
      <a
        href="/otra"
        onClick={(e) => {
          e.preventDefault();
          visit();
        }}
      >
        Otra pantalla
      </a>
    </>
  );
}

const edit = () => userEvent.type(screen.getByLabelText('Nombre'), 'Ana');
const go = () => userEvent.click(screen.getByText('Otra pantalla'));

describe('unsaved changes warning', () => {
  afterEach(() => resetUnsaved());

  it('lets through when nothing changed', async () => {
    const visit = vi.fn();
    render(<Form visit={visit} />);
    await go();
    expect(visit).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
  });

  it('"Cancelar" stays and keeps what was typed', async () => {
    const visit = vi.fn();
    render(<Form visit={visit} onSave={() => Promise.resolve(true)} />);
    await edit();
    await go();
    await userEvent.click(await screen.findByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByText(TITLE)).not.toBeInTheDocument());
    expect(visit).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Nombre')).toHaveValue('Ana');
  });

  it('"Salir sin guardar" discards and goes on', async () => {
    const visit = vi.fn();
    const onSave = vi.fn();
    render(<Form visit={visit} onSave={onSave} />);
    await edit();
    await go();
    await userEvent.click(await screen.findByRole('button', { name: 'Salir sin guardar' }));
    await waitFor(() => expect(visit).toHaveBeenCalledTimes(1));
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Nombre')).toHaveValue('');
  });

  it('"Guardar" saves and goes on', async () => {
    const visit = vi.fn();
    const onSave = vi.fn(() => Promise.resolve(true));
    render(<Form visit={visit} onSave={onSave} />);
    await edit();
    await go();
    await userEvent.click(await screen.findByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(visit).toHaveBeenCalledTimes(1));
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('stays on the form when it could not save', async () => {
    const visit = vi.fn();
    render(<Form visit={visit} onSave={() => Promise.resolve(false)} />);
    await edit();
    await go();
    await userEvent.click(await screen.findByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(screen.queryByText(TITLE)).not.toBeInTheDocument());
    expect(visit).not.toHaveBeenCalled();
    // It still warns next time.
    await go();
    expect(await screen.findByText(TITLE)).toBeInTheDocument();
  });

  it('does not offer to save without `onSave`', async () => {
    render(<Form visit={vi.fn()} />);
    await edit();
    await go();
    await screen.findByText(TITLE);
    expect(screen.queryByRole('button', { name: 'Guardar' })).not.toBeInTheDocument();
  });

  it('stops F5 and closing the tab', async () => {
    render(<Form visit={vi.fn()} />);
    await edit();
    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    // fireEvent returns false when someone cancelled the event.
    expect(fireEvent.keyDown(document.body, { key: 'F5' })).toBe(false);
    expect(await screen.findByText(TITLE)).toBeInTheDocument();
  });

  it('asks once per form with changes', async () => {
    const discarded: string[] = [];
    function Two() {
      useUnsavedGuard({ dirty: true, onDiscard: () => discarded.push('page') });
      return <Inner />;
    }
    function Inner() {
      useUnsavedGuard({ dirty: true, onDiscard: () => discarded.push('dialog') });
      return <UnsavedDialog />;
    }
    const action = vi.fn();
    render(<Two />);
    act(() => requestLeave(action));
    await userEvent.click(await screen.findByRole('button', { name: 'Salir sin guardar' }));
    await waitFor(() => expect(discarded).toHaveLength(1));
    expect(action).not.toHaveBeenCalled();
    await userEvent.click(await screen.findByRole('button', { name: 'Salir sin guardar' }));
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(discarded).toHaveLength(2);
  });

  it('saves a React Hook Form only when it validates', async () => {
    const save = vi.fn(() => Promise.resolve());
    const visit = vi.fn();
    function HookForm() {
      const form = useForm<{ name: string }>({ defaultValues: { name: '' } });
      useFormGuard(form, { save });
      return (
        <>
          <UnsavedDialog />
          <input aria-label="Nombre" {...form.register('name', { minLength: 3 })} />
        </>
      );
    }
    render(<HookForm />);
    await userEvent.type(screen.getByLabelText('Nombre'), 'An');
    act(() => requestLeave(visit));
    await userEvent.click(await screen.findByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(screen.queryByText(TITLE)).not.toBeInTheDocument());
    expect(save).not.toHaveBeenCalled();
    expect(visit).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText('Nombre'), 'a');
    act(() => requestLeave(visit));
    await userEvent.click(await screen.findByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(visit).toHaveBeenCalledTimes(1));
    expect(save).toHaveBeenCalledWith({ name: 'Ana' });
  });
});
