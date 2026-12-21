import { z } from 'zod';
import { type AiClient, AiError, type AiRequest } from './ai-client';

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions';
/** After a 429 nothing is sent for a while: the free tier counts rejected requests too. */
const COOLDOWN_MS = 60_000;
const MAX_COOLDOWN_MS = 60 * 60_000;

const responseSchema = z.object({
  steps: z.array(
    z.looseObject({
      type: z.string(),
      content: z.array(z.looseObject({ type: z.string(), text: z.string().optional() })).nullish(),
    }),
  ),
});

/** Text of the last model output of an interaction (thoughts and other steps are skipped). */
export function outputText(body: unknown): string {
  const parsed = responseSchema.safeParse(body);
  const output = parsed.data?.steps.findLast((step) => step.type === 'model_output');
  const text = (output?.content ?? [])
    .filter((part) => part.type === 'text')
    .map((part) => part.text ?? '')
    .join('');
  if (!text.trim()) throw new AiError('invalid_response', 'Gemini answered without text');
  return text;
}

/** Google Gemini through its Interactions API, with structured output and nothing stored. */
export class GeminiClient implements AiClient {
  private blockedUntil = 0;

  constructor(
    private readonly apiKey: string,
    private readonly model: string,
    private readonly fetchFn: typeof fetch = fetch,
    private readonly now: () => number = Date.now,
  ) {}

  async generateJson(request: AiRequest): Promise<unknown> {
    if (this.now() < this.blockedUntil) throw new AiError('quota', 'Gemini quota cooldown');
    let body: unknown;
    try {
      const res = await this.fetchFn(ENDPOINT, {
        method: 'POST',
        headers: { 'x-goog-api-key': this.apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: this.model,
          system_instruction: request.system,
          input: request.input,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: request.schema,
          },
          generation_config: { thinking_level: 'minimal' },
          store: false,
        }),
        // Covers the whole exchange, the body included.
        signal: AbortSignal.timeout(request.timeoutMs),
      });
      if (res.status === 429) {
        const seconds = Number(res.headers.get('retry-after'));
        const wait = seconds > 0 ? Math.min(seconds * 1000, MAX_COOLDOWN_MS) : COOLDOWN_MS;
        this.blockedUntil = this.now() + wait;
        throw new AiError('quota', 'Gemini quota exceeded');
      }
      if (!res.ok) {
        // The error text explains wrong keys and models; it never repeats the key.
        const detail = (await res.text()).slice(0, 300);
        throw new AiError('unavailable', `Gemini answered ${res.status}: ${detail}`);
      }
      body = await res.json();
    } catch (error) {
      if (error instanceof AiError) throw error;
      if (error instanceof Error && error.name === 'TimeoutError') {
        throw new AiError('timeout', `Gemini took more than ${request.timeoutMs} ms`);
      }
      throw new AiError('unavailable', error instanceof Error ? error.message : 'Unknown error');
    }
    try {
      return JSON.parse(outputText(body));
    } catch (error) {
      if (error instanceof AiError) throw error;
      throw new AiError('invalid_response', 'Gemini did not answer valid JSON');
    }
  }
}

/** Null without GEMINI_API_KEY: the AI features stay off. */
export function createAiClient(env: {
  GEMINI_API_KEY?: string;
  GEMINI_MODEL: string;
}): AiClient | null {
  return env.GEMINI_API_KEY ? new GeminiClient(env.GEMINI_API_KEY, env.GEMINI_MODEL) : null;
}
