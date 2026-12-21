const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu;
const URL_QUERY = /(https?:\/\/[^\s?#]+)[?#][^\s)>\]]*/gi;
/** Digits with the separators of phones, documents and cards. */
const NUMBER = /\+?\d(?:[ .()-]{0,2}\d){6,}/g;
const DATE = /^(?:\d{4}-\d{2}-\d{2}|\d{1,2}[-.]\d{1,2}[-.]\d{4})$/;

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Removes personal data from a text before it leaves for the AI provider: emails, long numbers
 * (phones, documents, cards), the query of the links and the given names. It is a safety net, not
 * a guarantee: free text can always hold something else.
 */
export function maskPersonalData(text: string, names: (string | null | undefined)[] = []): string {
  let masked = text
    .replace(EMAIL, '[email]')
    .replace(URL_QUERY, '$1')
    .replace(NUMBER, (match) => (DATE.test(match) ? match : '[número]'));
  for (const name of names) {
    const clean = name?.trim();
    if (!clean || clean.length < 3) continue;
    masked = masked.replace(
      new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(clean)}(?![\\p{L}\\p{N}])`, 'giu'),
      '[nombre]',
    );
  }
  return masked;
}
