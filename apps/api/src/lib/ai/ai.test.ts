import { describe, expect, it, vi } from 'vitest';
import { AiError } from './ai-client';
import { GeminiClient, outputText } from './gemini';
import { maskPersonalData } from './mask';

const request = { system: 'Regla', input: 'Texto', schema: { type: 'object' }, timeoutMs: 1000 };
const answer = (text: string) => ({
  steps: [
    { type: 'thought', summary: [] },
    { type: 'model_output', content: [{ type: 'text', text }] },
  ],
});
const json = (body: unknown, init?: ResponseInit) => new Response(JSON.stringify(body), init);

describe('GeminiClient', () => {
  it('asks for structured output without storing it and parses the answer', async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => json(answer('{"category":"Pagos"}')));
    const client = new GeminiClient('test-key', 'gemini-test', fetchFn);
    await expect(client.generateJson(request)).resolves.toEqual({ category: 'Pagos' });

    const [url, init] = fetchFn.mock.calls[0]!;
    expect(String(url)).not.toContain('test-key');
    expect(new Headers(init!.headers).get('x-goog-api-key')).toBe('test-key');
    expect(JSON.parse(init!.body as string)).toMatchObject({
      model: 'gemini-test',
      system_instruction: 'Regla',
      input: 'Texto',
      store: false,
      response_format: { mime_type: 'application/json', schema: { type: 'object' } },
    });
  });

  it('stops calling for a while after a 429', async () => {
    let now = 0;
    const fetchFn = vi.fn<typeof fetch>(async () => json({}, { status: 429 }));
    const client = new GeminiClient('k', 'm', fetchFn, () => now);
    await expect(client.generateJson(request)).rejects.toMatchObject({ kind: 'quota' });
    await expect(client.generateJson(request)).rejects.toMatchObject({ kind: 'quota' });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    now = 60_000;
    await expect(client.generateJson(request)).rejects.toMatchObject({ kind: 'quota' });
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('turns every failure into an AiError', async () => {
    const failing = (fetchFn: typeof fetch, timeoutMs = 1000) =>
      new GeminiClient('k', 'm', fetchFn).generateJson({ ...request, timeoutMs });
    await expect(failing(async () => json({}, { status: 500 }))).rejects.toMatchObject({
      kind: 'unavailable',
    });
    await expect(failing(async () => json(answer('no es json')))).rejects.toMatchObject({
      kind: 'invalid_response',
    });
    await expect(failing(async () => json({ steps: [] }))).rejects.toMatchObject({
      kind: 'invalid_response',
    });
    await expect(
      failing(
        (_url, init) =>
          new Promise((_resolve, reject) => {
            init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason as Error));
          }),
        20,
      ),
    ).rejects.toMatchObject({ kind: 'timeout' });
  });

  it('refuses an answer without text', () => {
    expect(() => outputText({ steps: [{ type: 'thought' }] })).toThrow(AiError);
  });
});

describe('maskPersonalData', () => {
  it('removes emails, long numbers, link queries and the given names', () => {
    const masked = maskPersonalData(
      'Soy Ana Pérez de Acme (ana.perez+x@acme.com.ar), tel +54 9 11 5555-1234, DNI 30.123.456. ' +
        'Entré a https://acme.com/reset?token=abc123 y falla.',
      ['ana pérez', 'Acme', null],
    );
    expect(masked).not.toMatch(/ana|pérez|5555|30\.123|token|abc123/i);
    expect(masked).toContain('Soy [nombre] de [nombre] ([email])');
    expect(masked).toContain('https://');
  });

  it('keeps what helps to understand the problem', () => {
    const text = 'Desde el 2026-12-21 el error 500 aparece en la versión 4.12 y el pedido #1042';
    expect(maskPersonalData(text, ['Ana'])).toBe(text);
    expect(maskPersonalData('La mañana de Ana', ['Ana'])).toBe('La mañana de [nombre]');
  });
});
