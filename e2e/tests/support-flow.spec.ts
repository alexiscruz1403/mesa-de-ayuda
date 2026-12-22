import { type Browser, expect, type Page, test } from '@playwright/test';

/** Signs in with the one-click demo button of the login page (SPEC §9) in a fresh context. */
async function signInAsDemo(
  browser: Browser,
  role: 'cliente' | 'agente' | 'supervisor',
): Promise<Page> {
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

test('a visitor chats from the widget of another site and gets the reply live', async ({
  browser,
}) => {
  const stamp = Date.now().toString(36);
  const question = `¿Tienen turno para el sábado? (e2e ${stamp})`;
  const reply = `Sí, a las 10 queda lugar (e2e ${stamp}).`;

  const site = await (await browser.newContext()).newPage();
  await site.goto('/demo');
  await site.getByRole('button', { name: 'Abrir el chat de soporte' }).click();
  const chat = site.frameLocator('iframe[title="Chat de soporte"]');
  await chat.getByLabel('Nombre').fill('Vera Visitante');
  await chat.getByLabel('Email').fill(`vera-${stamp}@example.com`);
  await chat.getByLabel('Mensaje').fill(question);
  await chat.getByRole('button', { name: 'Iniciar el chat' }).click();
  await expect(chat.getByText(question)).toBeVisible();
  const intro = await chat.getByText(/Consulta #\d+/).textContent();
  const number = Number(/#(\d+)/.exec(intro ?? '')?.[1]);

  const agent = await signInAsDemo(browser, 'supervisor');
  await agent.goto(`/app/tickets/${number}`);
  await expect(agent.getByText('Email sin verificar.')).toBeVisible();
  const composer = agent.getByLabel('Mensaje', { exact: true });
  await composer.pressSequentially(reply.slice(0, 5));
  await expect(chat.getByText('Te están respondiendo…')).toBeVisible();
  await composer.fill(reply);
  await agent.getByRole('button', { name: /^Enviar/ }).click();
  await expect(chat.getByText(reply)).toBeVisible();

  // The conversation is still there after reloading the site, and it goes both ways.
  await site.reload();
  await site.getByRole('button', { name: 'Abrir el chat de soporte' }).click();
  await expect(chat.getByText(reply)).toBeVisible();
  await chat.getByLabel('Mensaje').fill('¡Perfecto, gracias!');
  await chat.getByRole('button', { name: 'Enviar' }).click();
  await expect(
    agent.getByRole('region', { name: 'Conversación' }).getByText('¡Perfecto, gracias!'),
  ).toBeVisible();
});
