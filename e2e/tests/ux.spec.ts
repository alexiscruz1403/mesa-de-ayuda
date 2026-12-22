import { expect, type Page, test } from '@playwright/test';

const TITLE = 'Tenés cambios sin guardar';

async function signIn(page: Page, role: 'admin' | 'supervisor') {
  await page.goto('/login');
  await page.getByRole('button', { name: `Entrar como ${role}` }).click();
  await expect(page).toHaveURL(/\/app\/inbox/);
}

test('the root goes straight to the login', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
});

test('warns about unsaved settings on a link, back and F5', async ({ page }) => {
  await signIn(page, 'admin');
  const nav = page.getByRole('navigation', { name: 'Navegación principal' });
  await nav.getByRole('link', { name: 'Configuración' }).click();
  const company = page.getByLabel('Nombre de la empresa');
  await expect(company).not.toHaveValue('');
  const original = await company.inputValue();
  const warning = page.getByRole('alertdialog', { name: TITLE });

  // A link: "Cancelar" stays and keeps what was typed.
  await company.fill(`${original} X`);
  await nav.getByRole('link', { name: 'Bandeja', exact: true }).click();
  await warning.getByRole('button', { name: 'Cancelar' }).click();
  await expect(warning).toBeHidden();
  await expect(page).toHaveURL(/\/app\/admin\/settings$/);
  await expect(company).toHaveValue(`${original} X`);

  // F5: "Salir sin guardar" reloads with the saved value.
  await page.keyboard.press('F5');
  // The form goes back to the saved value before the reload ends: wait for the new page.
  const reloaded = page.waitForEvent('load');
  await warning.getByRole('button', { name: 'Salir sin guardar' }).click();
  await reloaded;
  await expect(company).toHaveValue(original);

  // Back: "Guardar" saves and goes on.
  await company.fill(`${original} Y`);
  await page.evaluate('history.back()');
  await warning.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/inbox/);

  // It was saved; put the original back.
  await nav.getByRole('link', { name: 'Configuración' }).click();
  await expect(company).toHaveValue(`${original} Y`);
  await company.fill(original);
  // Not the toast: the one of the previous save may still be on screen.
  const saved = page.waitForResponse((response) => response.request().method() === 'PATCH');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await saved;
  await expect(page.getByRole('button', { name: 'Guardar cambios' })).toBeDisabled();
  await nav.getByRole('link', { name: 'Bandeja', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/inbox/);
});

test('refreshing the inbox asks for the tickets again', async ({ page }) => {
  await signIn(page, 'supervisor');
  await expect(page.getByRole('tabpanel')).toContainText('#');
  const again = page.waitForRequest(
    (request) =>
      request.url().includes('/api/v1/tickets?') &&
      request.headers()['cache-control'] === 'no-cache',
  );
  await page.getByRole('button', { name: 'Actualizar' }).click();
  await again;
});
