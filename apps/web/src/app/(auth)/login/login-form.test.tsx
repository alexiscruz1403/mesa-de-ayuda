import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from '@/lib/api-client';
import { LoginForm } from './login-form';

const { login, replace } = vi.hoisted(() => ({ login: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/lib/auth/auth-provider', () => ({ useSession: () => ({ login }) }));

const demo = (role: string) => screen.getByRole('button', { name: `Entrar como ${role}` });

beforeEach(() => vi.resetAllMocks());

describe('LoginForm', () => {
  it('keeps the demo button loading until the next screen, with everything else blocked', async () => {
    login.mockResolvedValue({ user: { role: 'agent' } });
    render(<LoginForm />);
    const button = demo('agente');
    await userEvent.click(button);

    expect(login).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'agente@demo.mesadeayuda', type: 'staff' }),
    );
    expect(replace).toHaveBeenCalledWith('/app/inbox');
    expect(button).toHaveTextContent('Entrando…');
    expect(button).toHaveAttribute('aria-busy', 'true');
    for (const name of ['Entrar', 'Entrar como admin', 'Entrar como cliente'])
      expect(screen.getByRole('button', { name })).toBeDisabled();
    expect(screen.getByRole('radio', { name: 'Cliente' })).toBeDisabled();
    // Nothing suggests that the form has to be sent too.
    expect(screen.getByLabelText('Email')).toHaveValue('');
  });

  it('shows the error and lets the person try again', async () => {
    login.mockRejectedValue(new ApiRequestError(500, 'INTERNAL', 'Falló'));
    render(<LoginForm />);
    await userEvent.click(demo('cliente'));
    expect(await screen.findByText('Falló')).toBeInTheDocument();
    expect(demo('cliente')).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeEnabled();
  });

  it('keeps "Entrar" loading after a successful answer', async () => {
    login.mockResolvedValue({ user: { role: 'customer' } });
    render(<LoginForm />);
    await userEvent.type(screen.getByLabelText('Email'), 'ana@example.com');
    await userEvent.type(screen.getByLabelText('Contraseña'), 'Secreta123!');
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByRole('button', { name: 'Entrando…' })).toBeDisabled();
    expect(replace).toHaveBeenCalledWith('/portal/tickets');
    expect(demo('admin')).toBeDisabled();
  });
});
