import { BadRequestError } from './errors';

/** Keyset cursor: the sort value and id of the last row of the page, as opaque base64url JSON. */
export interface Cursor {
  v: string;
  id: string;
}

export function encodeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString('base64url');
}

export function decodeCursor(raw: string | undefined): Cursor | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as Partial<Cursor>;
    if (typeof parsed.v === 'string' && typeof parsed.id === 'string') {
      return { v: parsed.v, id: parsed.id };
    }
  } catch {
    // falls through
  }
  throw new BadRequestError('El cursor de paginación no es válido');
}

/** Rows come with limit + 1 items: the extra one only tells there is a next page. */
export function toPage<T>(rows: T[], limit: number, cursorOf: (row: T) => Cursor) {
  const hasMore = rows.length > limit;
  const data = hasMore ? rows.slice(0, limit) : rows;
  const last = data.at(-1);
  return { data, nextCursor: hasMore && last ? encodeCursor(cursorOf(last)) : null };
}
