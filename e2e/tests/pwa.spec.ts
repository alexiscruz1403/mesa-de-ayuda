import { expect, test } from '@playwright/test';

const apps = [
  { button: 'admin', role: 'admin', name: 'Mesa de ayuda Administración', home: '/app/inbox' },
  {
    button: 'supervisor',
    role: 'supervisor',
    name: 'Mesa de ayuda Supervisor',
    home: '/app/inbox',
  },
  { button: 'agente', role: 'agent', name: 'Mesa de ayuda Agente', home: '/app/inbox' },
  { button: 'cliente', role: 'customer', name: 'Mesa de ayuda Cliente', home: '/portal/tickets' },
];

for (const app of apps) {
  test(`${app.role} gets its own installable app`, async ({ page }) => {
    await page.goto('/login');
    await expect(page.locator('link[rel="manifest"]')).toHaveCount(0);
    await page.getByRole('button', { name: `Entrar como ${app.button}` }).click();
    await expect(page).toHaveURL(new RegExp(app.home));

    const link = page.locator('head > link[rel="manifest"]');
    await expect(link).toHaveAttribute('href', `/manifests/${app.role}`);
    const response = await page.request.get(`/manifests/${app.role}`);
    expect(response.headers()['content-type']).toContain('application/manifest+json');
    const manifest = await response.json();
    expect(manifest).toMatchObject({ name: app.name, start_url: app.home });
    for (const icon of manifest.icons)
      expect((await page.request.get(icon.src)).headers()['content-type']).toBe('image/png');
  });
}

test('shows the offline page for what is not on the device, and comes back', async ({
  page,
  context,
}) => {
  await page.goto('/login');
  // The first visit registers the service worker, which then takes control of the page.
  await page.getByRole('button', { name: 'Entrar como cliente' }).click();
  await expect(page).toHaveURL(/\/portal\/tickets/);
  await page.waitForFunction('navigator.serviceWorker.controller !== null');

  await context.setOffline(true);
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Sin conexión' })).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByRole('link', { name: 'Mis tickets' })).toBeVisible();
});
