import { z } from 'zod';

/** `POST /tickets/:number/suggest-reply` (stage 7): a draft that the agent reviews and sends. */
export const suggestedReplySchema = z.object({ body: z.string() });
export type SuggestedReply = z.infer<typeof suggestedReplySchema>;
