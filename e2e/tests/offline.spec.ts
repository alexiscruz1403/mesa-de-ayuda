/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
import { type Browser, type BrowserContext, expect, type Page, test } from '@playwright/test';

/**
 * Work without a connection (SPEC §5.8). It needs the production build: in development the pages
 * and their files change all the time, so the service worker cannot keep them.
 */
type Role = 'cliente' | 'agente' | 'supervisor';

async function signIn(
  browser: Browser,
  role: Role,
): Promise<{ page: Page; context: BrowserContext }> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('/login');
  await page.getByRole('button', { name: `Entrar como ${role}` }).click();
  await expect(page).toHaveURL(role === 'cliente' ? /\/portal\/tickets$/ : /\/app\/inbox/);
  return { page, context };
}

const banner = (page: Page) => page.getByRole('status').filter({ hasText: 'Sin conexión' });
const stamp = () => Date.now().toString(36);

/** Number of values saved in IndexedDB under each prefix, and of saved pages. */
const saved = (page: Page) =>
  page.evaluate(async () => {
    const keys = await new Promise<string[]>((resolve, reject) => {
      const open = indexedDB.open('helpdesk-offline');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        if (!db.objectStoreNames.contains('data')) return resolve([]);
        const all = db.transaction('data').objectStore('data').getAllKeys();
        all.onsuccess = () => {
          db.close();
          resolve(all.result.map(String));
        };
      };
    });
    const pages = (await caches.has('helpdesk-pages'))
      ? await (await caches.open('helpdesk-pages')).keys()
      : [];
    return { keys, pages: pages.map((request) => new URL(request.url).pathname) };
  });

/** Waits until this ticket, its page and what the forms need are on the device. */
async function waitUntilSaved(page: Page, path: string) {
  await expect.poll(async () => (await saved(page)).pages, { timeout: 45_000 }).toContain(path);
  const number = Number(path.split('/').pop());
  await expect
    .poll(
      () =>
        page.evaluate(
          (n) =>
            new Promise<boolean>((resolve) => {
              const open = indexedDB.open('helpdesk-offline');
              open.onsuccess = () => {
                const db = open.result;
                const all = db.transaction('data').objectStore('data').getAll();
                all.onsuccess = () => {
                  db.close();
                  const text = JSON.stringify(all.result);
                  resolve(
                    text.includes(`["ticket",${n},"timeline"`) && text.includes('["categories"]'),
                  );
                };
              };
            }),
          number,
        ),
      { timeout: 45_000 },
    )
    .toBe(true);
}

/** A ticket of the demo customer, created in their portal. */
async function createTicket(page: Page, subject: string): Promise<number> {
  await page.goto('/portal/tickets/new');
  await page.getByLabel('Asunto').fill(subject);
  await page.getByRole('combobox', { name: /^Tema/ }).selectOption({ label: 'Acceso y cuenta' });
  await page.getByLabel('Descripción').fill('Se me cierra la sesión todo el tiempo.');
  await page.getByRole('button', { name: 'Enviar ticket' }).click();
  await expect(page).toHaveURL(/\/portal\/tickets\/\d+$/);
  return Number(new URL(page.url()).pathname.split('/').pop());
}

test('opens tickets that were never visited, without a connection', async ({ browser }) => {
  const { page, context } = await signIn(browser, 'agente');
  const link = page.locator('a[href^="/app/tickets/"]:not([href$="/new"]):visible').first();
  const path = (await link.getAttribute('href'))!;
  await waitUntilSaved(page, path);

  await context.setOffline(true);
  await expect(banner(page)).toBeVisible();
  await page.reload();
  await expect(banner(page)).toBeVisible();
  await page.locator(`a[href="${path}"]:visible`).first().click();
  await expect(page).toHaveURL(new RegExp(`${path}$`));
  await expect(page.getByLabel('Mensaje', { exact: true })).toBeVisible();

  await context.setOffline(false);
  await expect(banner(page)).toHaveCount(0);
  await context.close();
});

test('sends what was written offline once, by itself, after reconnecting', async ({ browser }) => {
  const id = stamp();
  const subject = `Creado con conexión (e2e ${id})`;
  const reply = `Escrito sin conexión (e2e ${id})`;
  const offlineSubject = `Creado sin conexión (e2e ${id})`;
  const { page, context } = await signIn(browser, 'cliente');
  const number = await createTicket(page, subject);
  await page.goto(`/portal/tickets/${number}`);
  await waitUntilSaved(page, `/portal/tickets/${number}`);
  await expect.poll(async () => (await saved(page)).pages).toContain('/portal/tickets/new');
  // Where the form goes after sending.
  await expect.poll(async () => (await saved(page)).pages).toContain('/portal/tickets');

  await context.setOffline(true);
  await expect(banner(page)).toBeVisible();
  await page.getByLabel('Mensaje', { exact: true }).fill(reply);
  await page.getByRole('button', { name: /^Enviar/ }).click();
  const queued = page.getByRole('list', { name: 'Mensajes por enviar' });
  await expect(queued.getByText(reply)).toBeVisible();

  await page.goto('/portal/tickets/new');
  await page.getByLabel('Asunto').fill(offlineSubject);
  await page.getByRole('combobox', { name: /^Tema/ }).selectOption({ label: 'Acceso y cuenta' });
  await page.getByLabel('Descripción').fill('Lo escribí en el tren, sin señal.');
  await page.getByRole('button', { name: 'Enviar ticket' }).click();
  await expect(page).toHaveURL(/\/portal\/tickets$/);
  const waiting = page.getByRole('region', { name: 'Tickets por enviar' });
  await expect(waiting.getByText(offlineSubject)).toBeVisible();

  // Closing and opening the app loses nothing.
  await page.reload();
  await expect(waiting.getByText(offlineSubject)).toBeVisible();
  await expect(page.getByRole('button', { name: '2 envíos pendientes' })).toBeVisible();

  await context.setOffline(false);
  await expect(banner(page)).toHaveCount(0);
  await expect(waiting).toHaveCount(0);
  await expect(page.locator('a', { hasText: offlineSubject }).first()).toBeVisible();
  await page.goto(`/portal/tickets/${number}`);
  await expect(page.getByText(reply)).toHaveCount(1);
  await expect(queued).toHaveCount(0);
  await context.close();
});

test('explains what could not be sent because the ticket was closed meanwhile', async ({
  browser,
}) => {
  const id = stamp();
  const reply = `Llega tarde (e2e ${id})`;
  const { page, context } = await signIn(browser, 'cliente');
  const number = await createTicket(page, `Se cierra mientras tanto (e2e ${id})`);
  await context.setOffline(true);
  await expect(banner(page)).toBeVisible();
  await page.getByLabel('Mensaje', { exact: true }).fill(reply);
  await page.getByRole('button', { name: /^Enviar/ }).click();
  await expect(page.getByRole('list', { name: 'Mensajes por enviar' })).toContainText(reply);

  // The supervisor closes it from another computer.
  const staff = await signIn(browser, 'supervisor');
  const login = await staff.page.request.post('/api/v1/auth/refresh');
  const { accessToken } = await login.json();
  for (const status of ['resolved', 'closed']) {
    const response = await staff.page.request.post(`/api/v1/tickets/${number}/status`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      data: { status, reason: 'Cerrado por la prueba' },
    });
    expect(response.ok(), await response.text()).toBe(true);
  }
  await staff.context.close();

  await context.setOffline(false);
  await expect(page.getByText('No pudimos enviar 1 pendiente')).toBeVisible();
  await page.getByRole('button', { name: 'Ver', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Envíos pendientes' });
  await expect(dialog).toContainText(reply);
  await expect(dialog).toContainText('No se pudo enviar');
  await dialog.getByRole('button', { name: 'Descartar' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('No pudimos enviar 1 pendiente')).toHaveCount(0);
  await context.close();
});

test('leaves nothing on the device after signing out', async ({ browser }) => {
  const { page, context } = await signIn(browser, 'agente');
  // Slow pages: some are still on their way to the device when they sign out.
  let slowPages = 0;
  await context.route(/\/app\/tickets\/\d+$/, async (route) => {
    const response = await route.fetch();
    slowPages += 1;
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    await route.fulfill({ response }).catch(() => undefined);
  });
  await expect.poll(async () => (await saved(page)).keys.length, { timeout: 30_000 }).toBe(1);
  await expect
    .poll(async () => (await saved(page)).pages.length, { timeout: 30_000 })
    .toBeGreaterThan(0);
  await expect.poll(() => slowPages).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Tu cuenta' }).click();
  await page.getByRole('menuitem', { name: 'Cerrar sesión' }).click();
  await expect(page).toHaveURL(/\/login/);
  // Long enough for what was still being saved when they left.
  await page.waitForTimeout(2_000);
  await expect.poll(() => saved(page)).toEqual({ keys: [], pages: [] });
  expect(await page.evaluate(() => localStorage.getItem('helpdesk:session'))).toBeNull();
  await context.close();
});
