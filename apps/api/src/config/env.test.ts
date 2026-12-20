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

  it('rejects a prefix with slashes', () => {
    expect(() => parseEnv({ DATABASE_URL, R2_PREFIX: 'soporte/' })).toThrow(/R2_PREFIX/);
  });
});
