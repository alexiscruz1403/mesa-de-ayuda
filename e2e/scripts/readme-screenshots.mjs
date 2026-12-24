// README images: the gallery in light and dark, and the demo GIF.
//   node e2e/scripts/readme-screenshots.mjs [all|gallery|gif] [baseUrl]
// It opens tickets, answers them and signs in many times: use a seeded database that can be thrown
// away and run the API with NODE_ENV=test, so its rate limit does not stop the script. Better
// against the production build (`pnpm build`, then `start` in both apps).
// Writes to .github/readme and .github/media. Uses the installed Chrome.
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
// Next already installs sharp: no need for a dependency of its own.
const fromWeb = createRequire(join(ROOT, 'apps/web/package.json'));
const sharp = createRequire(fromWeb.resolve('next'))('sharp');

const only = process.argv[2] ?? 'all';
const BASE = process.argv[3] ?? 'http://localhost:3002';
const GITHUB = join(ROOT, '.github');
const PASSWORD = 'Demo1234!';
const DESKTOP = { width: 1280, height: 800 };
const PHONE = { width: 390, height: 844 };

if (!['all', 'gallery', 'gif'].includes(only)) {
  throw new Error('Usage: readme-screenshots.mjs [all|gallery|gif] [baseUrl]');
}
if (!['localhost', '127.0.0.1'].includes(new URL(BASE).hostname)) {
  throw new Error('This script creates tickets: run it only against a local server.');
}

// ── Pages ────────────────────────────────────────────────────────────────

/** `role`: the label of the one-click button of the login («Entrar como …»). */
async function session(browser, theme, viewport, role, scale = viewport === PHONE ? 2 : 1) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: scale,
    locale: 'es-AR',
    timezoneId: 'America/Argentina/Buenos_Aires',
    colorScheme: theme,
    reducedMotion: 'reduce',
  });
  await context.addInitScript((t) => localStorage.setItem('helpdesk:theme', t), theme);
  const page = await context.newPage();
  // Outside the test runner Playwright waits forever by default.
  page.setDefaultTimeout(30_000);
  if (role) {
    await page.goto(`${BASE}/login`);
    await page.getByRole('button', { name: `Entrar como ${role}` }).click();
    await page.waitForURL((url) => !url.pathname.startsWith('/login'));
  }
  return { context, page };
}

/** Waits for data and fonts, and hides the toasts (they do not leave a window in the background). */
async function settle(page) {
  // Off the last button, so nothing looks hovered.
  await page.mouse.move(0, 0);
  await page.waitForLoadState('networkidle');
  await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'));
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({ content: '[data-sonner-toaster] { display: none !important; }' });
  await page.waitForTimeout(400);
}

async function shot(page, name) {
  await settle(page);
  await page.screenshot({ path: join(GITHUB, 'readme', `${name}.png`) });
  console.log(`${name}.png`);
}

// ── API ──────────────────────────────────────────────────────────────────

async function api(path, { token, body } = {}) {
  const res = await fetch(`${BASE}/api/v1${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      'content-type': 'application/json',
      ...(token && { authorization: `Bearer ${token}` }),
    },
    body: body && JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return res.json();
}

/** The open ticket of this account with the longest conversation. */
async function liveliest(user, type, query) {
  const body = { email: `${user}@demo.mesadeayuda`, password: PASSWORD, type };
  const { accessToken: token } = await api('/auth/login', { body });
  const { data } = await api(`/tickets?limit=50${query}`, { token });
  const active = data.filter((t) => ['open', 'pending', 'on_hold'].includes(t.status));
  const scored = await Promise.all(
    active.map(async ({ number }) => {
      const messages = await api(`/tickets/${number}/messages`, { token });
      return { number, score: messages.length };
    }),
  );
  scored.sort((a, b) => b.score - a.score);
  if (!scored[0]) throw new Error(`No open ticket for ${user}: run the seed again.`);
  return scored[0].number;
}

// ── Gallery ──────────────────────────────────────────────────────────────

async function gallery(browser) {
  const [agentTicket, customerTicket] = await Promise.all([
    liveliest('agente', 'staff', '&view=mine'),
    liveliest('cliente', 'customer', ''),
  ]);

  const supervisor = async (theme) => {
    const { context, page } = await session(browser, theme, DESKTOP, 'supervisor');
    for (const [name, path] of [
      ['inbox', '/app/inbox?view=all'],
      ['dashboard', '/app/dashboard'],
      ['rules', '/app/admin/rules'],
      ['sla', '/app/admin/sla'],
    ]) {
      await page.goto(`${BASE}${path}`);
      await shot(page, `${name}-${theme}`);
    }
    await context.close();
  };

  const agent = async (theme) => {
    const desktop = await session(browser, theme, DESKTOP, 'agente');
    await desktop.page.goto(`${BASE}/app/tickets/${agentTicket}`);
    await shot(desktop.page, `ticket-${theme}`);
    await desktop.context.close();
    const phone = await session(browser, theme, PHONE, 'agente');
    await shot(phone.page, `agent-phone-${theme}`);
    await phone.context.close();
  };

  const customer = async (theme) => {
    const { context, page } = await session(browser, theme, PHONE, 'cliente');
    await shot(page, `portal-tickets-${theme}`);
    await page.goto(`${BASE}/portal/tickets/${customerTicket}`);
    // The conversation, not the form around it.
    await settle(page);
    await page
      .getByRole('heading', { name: 'Conversación' })
      .evaluate((h) => window.scrollBy(0, h.getBoundingClientRect().top - 90));
    await shot(page, `portal-chat-${theme}`);
    await context.close();
  };

  const widget = async (theme) => {
    const visitor = await session(browser, theme, DESKTOP);
    await visitor.page.goto(`${BASE}/demo`);
    await visitor.page.getByRole('button', { name: 'Abrir el chat de soporte' }).click();
    const chat = visitor.page.frameLocator('iframe[title="Chat de soporte"]');
    await chat.getByLabel('Nombre').fill('Vera Molina');
    await chat.getByLabel('Email').fill('vera.molina@example.com');
    await chat.getByLabel('Mensaje').fill('Hola, ¿tienen turno para un service el sábado?');
    await chat.getByRole('button', { name: 'Iniciar el chat' }).click();
    const intro = await chat.getByText(/Consulta #\d+/).textContent();
    const number = /#(\d+)/.exec(intro)[1];

    const reply = 'Hola, Vera. Sí, el sábado a las 10 queda un lugar. ¿Te lo reservo?';
    const staff = await session(browser, theme, DESKTOP, 'supervisor');
    await staff.page.goto(`${BASE}/app/tickets/${number}`);
    await staff.page.getByLabel('Mensaje', { exact: true }).fill(reply);
    await staff.page.getByRole('button', { name: /^Enviar/ }).click();
    await chat.getByText(reply).waitFor();
    await staff.context.close();
    await shot(visitor.page, `widget-${theme}`);
    await visitor.context.close();
  };

  const jobs = [supervisor, agent, customer, widget].flatMap((job) => [
    () => job('light'),
    () => job('dark'),
  ]);
  // Three at a time: more would only slow down the server.
  const next = async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) await job();
  };
  await Promise.all([next(), next(), next()]);
}

// ── GIF: one ticket, from the portal to the console and back ─────────────

const GIF = { width: 900, height: 600, caption: 44 };

async function gif(browser) {
  // The agent signs in first: new tickets are only assigned to people who are online.
  const { page: agent } = await session(browser, 'light', { width: 1280, height: 791 }, 'agente');
  const { page: customer } = await session(
    browser,
    'light',
    { width: 400, height: 667 },
    'cliente',
    2,
  );
  const frames = [];
  const frame = async (page, caption, delay = 2400) => {
    await settle(page);
    const image = await sharp(await page.screenshot())
      .resize({
        width: GIF.width,
        height: GIF.height - GIF.caption,
        fit: 'contain',
        background: '#e4e4e7',
      })
      .toBuffer();
    const text = Buffer.from(
      `<svg width="${GIF.width}" height="${GIF.caption}"><text x="50%" y="28" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="18" font-weight="600" fill="#fff">${caption}</text></svg>`,
    );
    frames.push({
      delay,
      image: await sharp({
        create: { width: GIF.width, height: GIF.height, channels: 3, background: '#18181b' },
      })
        .composite([
          { input: text, top: 0, left: 0 },
          { input: image, top: GIF.caption, left: 0 },
        ])
        .png()
        .toBuffer(),
    });
  };
  const center = (locator) => locator.evaluate((el) => el.scrollIntoView({ block: 'center' }));

  const subject = 'No puedo iniciar sesión en la caja';
  const reply = 'Hola, Carolina. Ya restablecimos tu acceso. ¿Podés probar de nuevo?';

  await customer.goto(`${BASE}/portal/tickets/new`);
  await customer.getByLabel('Asunto').fill(subject);
  await customer
    .getByRole('combobox', { name: /^Tema/ })
    .selectOption({ label: 'Acceso y cuenta' });
  await customer
    .getByLabel('Descripción')
    .fill('Desde esta mañana me dice que la contraseña es incorrecta.');
  await frame(customer, 'Customer: opens a ticket from the portal');
  await customer.getByRole('button', { name: 'Enviar ticket' }).click();
  await customer.waitForURL(/\/portal\/tickets\/\d+$/);
  const number = new URL(customer.url()).pathname.split('/').pop();

  // The inbox was open before the ticket existed and is never reloaded.
  const row = agent.locator(`a[href="/app/tickets/${number}"]:visible`).first();
  await row.waitFor();
  await frame(agent, 'Agent: the ticket arrives, already routed and assigned');
  await row.click();
  await agent.waitForURL(new RegExp(`/app/tickets/${number}$`));
  const composer = agent.getByLabel('Mensaje', { exact: true });
  await composer.fill(reply);
  await center(composer);
  await frame(agent, 'Agent: writes the reply');
  await agent.getByRole('button', { name: /^Enviar/ }).click();

  const answer = customer.getByText(reply);
  await answer.waitFor();
  await center(answer);
  await frame(customer, 'Customer: the reply arrives without reloading');

  await agent.getByRole('button', { name: 'Resolver' }).click();
  await agent.getByRole('button', { name: 'Resolver' }).waitFor({ state: 'detached' });
  await agent.evaluate(() => window.scrollTo(0, 0));
  await frame(agent, 'Agent: marks the ticket as resolved');

  const stars = customer.getByRole('radio', { name: /^5 de 5/ });
  await stars.click();
  await center(stars);
  await frame(customer, 'Customer: rates the service', 3500);

  const info = await sharp(
    frames.map((f) => f.image),
    { join: { animated: true } },
  )
    .gif({ delay: frames.map((f) => f.delay), loop: 0, effort: 10, dither: 0 })
    .toFile(join(GITHUB, 'media', 'demo.gif'));
  console.log(`demo.gif: ${frames.length} frames, ${Math.round(info.size / 1024)} KB`);
}

async function main() {
  await mkdir(join(GITHUB, 'readme'), { recursive: true });
  await mkdir(join(GITHUB, 'media'), { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    if (only !== 'gif') await gallery(browser);
    if (only !== 'gallery') await gif(browser);
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
