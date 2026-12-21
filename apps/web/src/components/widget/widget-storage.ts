/**
 * The conversation token, so it survives a reload of the site. Some browsers block the storage of
 * embedded pages: then it lasts while the page is open.
 */
const KEY = 'helpdesk:widget-token';
let memory: string | null = null;

export function readToken(): string | null {
  try {
    return window.localStorage.getItem(KEY) ?? memory;
  } catch {
    return memory;
  }
}

export function saveToken(token: string | null): void {
  memory = token;
  try {
    if (token) window.localStorage.setItem(KEY, token);
    else window.localStorage.removeItem(KEY);
  } catch {
    // Storage blocked: memory is enough.
  }
}
