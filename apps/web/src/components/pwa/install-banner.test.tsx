import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type InstallPromptEvent, resetInstall, setInstallRole } from '@/lib/pwa/install';
import { InstallBanner } from './install-banner';
import { IosGuide } from './ios-guide';

const DAY = 24 * 60 * 60 * 1000;
const banner = () => screen.queryByRole('region', { name: 'Instalar la app' });

function offer(outcome: 'accepted' | 'dismissed' = 'accepted') {
  const event = new Event('beforeinstallprompt', { cancelable: true }) as InstallPromptEvent;
  event.prompt = vi.fn(() => Promise.resolve({ outcome }));
  act(() => void window.dispatchEvent(event));
  return event;
}

beforeEach(() => {
  localStorage.clear();
  act(resetInstall);
});
afterEach(() => vi.restoreAllMocks());

describe('InstallBanner', () => {
  it('appears when the browser can install, and opens the installer', async () => {
    render(<InstallBanner role="agent" />);
    expect(banner()).toBeNull();
    const event = offer();
    expect(event.defaultPrevented).toBe(true);
    expect(banner()).toHaveTextContent('Instalá Mesa de ayuda Agente');
    await userEvent.click(screen.getByRole('button', { name: 'Instalar' }));
    expect(event.prompt).toHaveBeenCalledOnce();
    expect(banner()).toBeNull();
  });

  it('stays closed for 30 days, only for that role', async () => {
    const { rerender } = render(<InstallBanner role="agent" />);
    offer();
    await userEvent.click(screen.getByRole('button', { name: /^Cerrar/ }));
    expect(banner()).toBeNull();
    rerender(<InstallBanner role="customer" />);
    expect(banner()).toHaveTextContent('Mesa de ayuda Cliente');

    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + 29 * DAY);
    rerender(<InstallBanner role="agent" />);
    expect(banner()).toBeNull();
    vi.mocked(Date.now).mockReturnValue(now + 31 * DAY);
    rerender(<InstallBanner role="agent" />);
    expect(banner()).not.toBeNull();
  });

  it('cancelling the installer counts as closing it', async () => {
    render(<InstallBanner role="agent" />);
    offer('dismissed');
    await userEvent.click(screen.getByRole('button', { name: 'Instalar' }));
    offer();
    expect(banner()).toBeNull();
  });

  it('drops the prompt of another role', () => {
    render(<InstallBanner role="agent" />);
    act(() => setInstallRole('admin'));
    offer();
    expect(banner()).not.toBeNull();
    act(() => setInstallRole('agent'));
    expect(banner()).toBeNull();
  });

  it('is hidden inside the installed app', () => {
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
    render(<InstallBanner role="agent" />);
    offer();
    expect(banner()).toBeNull();
  });

  it('explains the steps on an iPhone', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS)');
    render(
      <>
        <InstallBanner role="customer" />
        <IosGuide role="customer" />
      </>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Cómo instalar' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Agregar a inicio');
    await userEvent.click(screen.getByRole('button', { name: 'Entendido' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
