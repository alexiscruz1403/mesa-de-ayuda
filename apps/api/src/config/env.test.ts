import { describe, expect, it } from 'vitest';
import { parseEnv } from './env';

const DATABASE_URL = 'postgresql://u:p@localhost:5434/helpdesk';

describe('parseEnv', () => {
  it('applies the development defaults', () => {
    const env = parseEnv({ DATABASE_URL, R2_BUCKET: '' });
    expect(env).toMatchObject({
      NODE_ENV: 'development',
      PORT: 4002,
      WEB_ORIGIN: 'http://localhost:3002',
      R2_PREFIX: 'soporte',
      R2_BUCKET: undefined,
    });
    expect(env.JWT_ACCESS_SECRET.length).toBeGreaterThanOrEqual(32);
  });

  it('requires the JWT secrets in production', () => {
    expect(() => parseEnv({ DATABASE_URL, NODE_ENV: 'production' })).toThrow(/JWT_ACCESS_SECRET/);
  });

  it.each(['soporte/', 'soporte//', ' soporte '])('normalizes the prefix "%s"', (prefix) => {
    expect(parseEnv({ DATABASE_URL, R2_PREFIX: prefix }).R2_PREFIX).toBe('soporte');
  });

  it('defaults an empty prefix to soporte', () => {
    expect(parseEnv({ DATABASE_URL, R2_PREFIX: '' }).R2_PREFIX).toBe('soporte');
  });

  it.each(['soporte/dev', '/soporte', 'Soporte', '../x'])('rejects the prefix "%s"', (prefix) => {
    expect(() => parseEnv({ DATABASE_URL, R2_PREFIX: prefix })).toThrow(/R2_PREFIX/);
  });
});

describe('APP_URL', () => {
  it('defaults to the first web origin without a trailing slash', () => {
    const env = parseEnv({
      DATABASE_URL,
      WEB_ORIGIN: 'https://a.example/ , http://localhost:3002',
    });
    expect(env.APP_URL).toBe('https://a.example');
  });

  it('uses the explicit value when set', () => {
    expect(parseEnv({ DATABASE_URL, APP_URL: 'https://b.example/' }).APP_URL).toBe(
      'https://b.example',
    );
  });
});

describe('DEMO_MODE', () => {
  it('is off unless it says exactly "true"', () => {
    expect(parseEnv({ DATABASE_URL }).DEMO_MODE).toBe(false);
    expect(parseEnv({ DATABASE_URL, DEMO_MODE: '' }).DEMO_MODE).toBe(false);
    expect(parseEnv({ DATABASE_URL, DEMO_MODE: 'false' }).DEMO_MODE).toBe(false);
    expect(parseEnv({ DATABASE_URL, DEMO_MODE: 'true' }).DEMO_MODE).toBe(true);
    // It deletes everything every night: a typo must not turn it on.
    expect(() => parseEnv({ DATABASE_URL, DEMO_MODE: '1' })).toThrow(/DEMO_MODE/);
  });
});
