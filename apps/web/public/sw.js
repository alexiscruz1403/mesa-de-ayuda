/*
 * Lets the app open without a connection: it keeps the pages of the console and the portal, and
 * their scripts, styles and fonts. The pages hold no data (tickets are in IndexedDB, managed by the
 * app) and nothing under /api is ever stored. A page that was not kept shows /offline.html.
 */
const FALLBACK_CACHE = 'helpdesk-offline-v3';
// The app deletes this one on sign-out (lib/offline/persist.ts).
const PAGES_CACHE = 'helpdesk-pages';
const ASSETS_CACHE = 'helpdesk-assets';
const OFFLINE = '/offline.html';
const IGNORED = ['/api/', '/socket.io', '/widget'];

const SAVED_AT = 'x-saved-at';
const HOUR = 60 * 60 * 1000;
/** A saved page is asked for again after this long. */
const REFRESH_MS = 12 * HOUR;
const MAX_AGE_MS = 7 * 24 * HOUR;
const MAX_PAGES = 80;
/** With a very slow network, a saved page is better than waiting. */
const SLOW_MS = 5000;

const isAppPage = (pathname) => /^\/(app|portal)(\/|$)/.test(pathname);
const isAsset = (pathname) => pathname.startsWith('/_next/static/');
const savedAt = (response) => Number(response?.headers.get(SAVED_AT)) || 0;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(FALLBACK_CACHE)
      .then((cache) => cache.add(new Request(OFFLINE, { cache: 'reload' })))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('helpdesk-offline-') && key !== FALLBACK_CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

// ─── Assets ───

/** Scripts, styles and fonts named in a page or in a stylesheet. */
function assetsIn(text) {
  const found = text.match(/(?:\/_next\/)?static\/(?:chunks|css|media)\/[\w~./-]+\.\w+/g) ?? [];
  return [...new Set(found.map((path) => (path.startsWith('/') ? path : `/_next/${path}`)))];
}

/** Fonts in a stylesheet have relative addresses. */
function assetsInCss(text, url) {
  const found = [...text.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)].map(
    (match) => new URL(match[1], new URL(url, self.location.origin)),
  );
  return found
    .filter((u) => u.origin === self.location.origin && isAsset(u.pathname))
    .map((u) => u.pathname);
}

async function saveAsset(cache, path) {
  let response = await cache.match(path);
  if (!response) {
    response = await fetch(path);
    if (!response.ok) return;
    await cache.put(path, response.clone());
  }
  if (!path.endsWith('.css')) return;
  await Promise.all(assetsInCss(await response.text(), path).map((p) => saveAsset(cache, p)));
}

/** Built files never change under the same name. In development they do: network first. */
async function serveAsset(request) {
  const cache = await caches.open(ASSETS_CACHE);
  const saved = await cache.match(request, { ignoreSearch: true });
  if (saved?.headers.get('cache-control')?.includes('immutable')) return saved;
  try {
    return await fetch(request);
  } catch (error) {
    if (saved) return saved;
    throw error;
  }
}

// ─── Pages ───

/** Goes up when the app deletes the pages: what was being saved until then is dropped. */
let cleared = 0;

async function savePage(pathname, response, startedAt) {
  const type = response.headers.get('content-type') ?? '';
  // A redirect means that the session or the role does not allow it.
  if (!response.ok || response.redirected || !type.startsWith('text/html')) return;
  const html = await response.text();
  const assets = await caches.open(ASSETS_CACHE);
  await Promise.all(assetsIn(html).map((path) => saveAsset(assets, path)));
  const headers = { 'content-type': type, [SAVED_AT]: String(Date.now()) };
  const policy = response.headers.get('content-security-policy');
  if (policy) headers['content-security-policy'] = policy;
  // Last, so a saved page always has its files.
  if (cleared !== startedAt) return;
  const pages = await caches.open(PAGES_CACHE);
  await pages.put(pathname, new Response(html, { headers }));
  if (cleared !== startedAt) await caches.delete(PAGES_CACHE);
}

/** Drops the old pages and the files that no page uses any more (a previous version of the app). */
async function prune() {
  const pages = await caches.open(PAGES_CACHE);
  const assets = await caches.open(ASSETS_CACHE);
  const saved = await Promise.all(
    (await pages.keys()).map(async (request) => ({
      request,
      response: await pages.match(request),
    })),
  );
  saved.sort((a, b) => savedAt(b.response) - savedAt(a.response));
  const used = new Set();
  for (const [index, { request, response }] of saved.entries()) {
    if (!response) continue;
    if (index >= MAX_PAGES || Date.now() - savedAt(response) > MAX_AGE_MS) {
      await pages.delete(request);
    } else {
      for (const path of assetsIn(await response.text())) used.add(path);
    }
  }
  for (const path of [...used].filter((p) => p.endsWith('.css'))) {
    const css = await assets.match(path);
    if (css) for (const font of assetsInCss(await css.text(), path)) used.add(font);
  }
  for (const request of await assets.keys()) {
    if (!used.has(new URL(request.url).pathname)) await assets.delete(request);
  }
}

async function savePages(paths, startedAt) {
  if (cleared !== startedAt) return;
  const pages = await caches.open(PAGES_CACHE);
  const queue = paths.filter((path) => typeof path === 'string' && isAppPage(path));
  const worker = async () => {
    for (let path = queue.shift(); path && cleared === startedAt; path = queue.shift()) {
      const age = Date.now() - savedAt(await pages.match(path));
      if (age > REFRESH_MS) await savePage(path, await fetch(path), startedAt);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  if (cleared === startedAt) await prune();
}

let saving = Promise.resolve();
self.addEventListener('message', (event) => {
  if (event.data?.type === 'clear-pages') {
    cleared += 1;
    event.waitUntil(caches.delete(PAGES_CACHE));
    return;
  }
  if (event.data?.type !== 'save-pages' || !Array.isArray(event.data.paths)) return;
  // One at a time: cleaning up must not run while another list is being saved.
  const startedAt = cleared;
  saving = saving.then(() => savePages(event.data.paths, startedAt)).catch(() => undefined);
  event.waitUntil(saving);
});

async function servePage(event, pathname) {
  const pages = await caches.open(PAGES_CACHE);
  const saved = isAppPage(pathname) ? await pages.match(pathname) : undefined;
  const network = fetch(event.request);
  let timer;
  try {
    const response = saved
      ? await Promise.race([
          network,
          new Promise((resolve) => {
            timer = setTimeout(resolve, SLOW_MS);
          }),
        ])
      : await network;
    if (!response) {
      network.catch(() => undefined);
      return saved;
    }
    // The proxy in front answers these while the app is down or being updated.
    if (saved && [502, 503, 504].includes(response.status)) return saved;
    return response;
  } catch {
    return saved ?? (await caches.match(OFFLINE)) ?? Response.error();
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const { origin, pathname } = new URL(request.url);
  if (origin !== self.location.origin) return;
  if (isAsset(pathname)) {
    event.respondWith(serveAsset(request));
    return;
  }
  if (request.mode !== 'navigate') return;
  if (IGNORED.some((prefix) => pathname.startsWith(prefix))) return;
  event.respondWith(servePage(event, pathname));
});
