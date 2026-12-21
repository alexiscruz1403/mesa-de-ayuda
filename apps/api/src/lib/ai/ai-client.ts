/** One request to a language model that answers JSON with the given shape. */
export interface AiRequest {
  /** What the model is and the rules it follows. Never contains customer text. */
  system: string;
  /** The material to work on (customer text goes here, already masked). */
  input: string;
  /** JSON Schema of the answer. */
  schema: Record<string, unknown>;
  timeoutMs: number;
}

export type AiErrorKind = 'quota' | 'timeout' | 'unavailable' | 'invalid_response';

export class AiError extends Error {
  constructor(
    readonly kind: AiErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'AiError';
  }
}

/** What the services use; tests swap in a fake. Failures are always an `AiError`. */
export interface AiClient {
  /** The parsed JSON of the answer: the caller validates it. */
  generateJson(request: AiRequest): Promise<unknown>;
}
