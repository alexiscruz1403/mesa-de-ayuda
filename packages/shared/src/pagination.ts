import { z } from 'zod';

/** `?limit=25&cursor=<opaque>` (SPEC §6). */
export const paginationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().min(1).max(500).optional(),
});

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

/** `{ data, nextCursor }`: nextCursor is null on the last page. */
export interface Page<T> {
  data: T[];
  nextCursor: string | null;
}

export const pageSchema = <T extends z.ZodType>(item: T) =>
  z.object({ data: z.array(item), nextCursor: z.string().nullable() });
