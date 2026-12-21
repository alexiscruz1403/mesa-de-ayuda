import { type Browser, expect, type Page, test } from '@playwright/test';

/** Signs in with the one-click demo button of the login page (SPEC §9) in a fresh context. */
async function signInAsDemo(browser: Browser, role: 'cliente' | 'agente'): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('/login');
  await page.getByRole('button', { name: `Entrar como ${role}` }).click();
  await expect(page).toHaveURL(role === 'cliente' ? /\/portal\/tickets$/ : /\/app\/inbox/);
  return page;
}

test('a customer ticket reaches the agent and the reply shows up live in the portal', async ({
  browser,
}) => {
  const stamp = Date.now().toString(36);
  const subject = `No puedo iniciar sesión (e2e ${stamp})`;
  const reply = `Hola, ya restablecimos tu acceso. Probá de nuevo (e2e ${stamp}).`;

  // The demo customer opens a ticket about access: the routing rules send it to Nivel 1.
  const customer = await signInAsDemo(browser, 'cliente');
  await customer.goto('/portal/tickets/new');
  await customer.getByLabel('Asunto').fill(subject);
  await customer
    .getByRole('combobox', { name: /^Tema/ })
    .selectOption({ label: 'Acceso y cuenta' });
  await customer
    .getByLabel('Descripción')
    .fill('Desde esta mañana el inicio de sesión me dice que la contraseña es incorrecta.');
  await customer.getByRole('button', { name: 'Enviar ticket' }).click();

  await expect(customer).toHaveURL(/\/portal\/tickets\/\d+$/);
  const number = Number(new URL(customer.url()).pathname.split('/').pop());
  await expect(customer.getByText(subject).first()).toBeVisible();

  // The demo agent works in Nivel 1, so the ticket is in their scope.
  const agent = await signInAsDemo(browser, 'agente');
  await agent.goto(`/app/tickets/${number}`);
  await expect(agent.getByText(subject).first()).toBeVisible();
  await agent.getByLabel('Mensaje', { exact: true }).fill(reply);
  await agent.getByRole('button', { name: /^Enviar/ }).click();
  await expect(agent.getByText(reply)).toBeVisible();

  // The customer never reloads: the reply arrives over the socket.
  await expect(customer.getByText(reply)).toBeVisible();
});
