import { describe, expect, it } from 'vitest';
import {
  durationToMs,
  generateOpaqueToken,
  hashToken,
  signAccessToken,
  verifyAccessToken,
} from './tokens';

const config = { JWT_ACCESS_SECRET: 'x'.repeat(40), ACCESS_TOKEN_TTL: '15m' };

describe('access tokens', () => {
  it('round-trips the payload', () => {
    const token = signAccessToken({ sub: 'user-1', kind: 'staff', role: 'agent' }, config);
    expect(verifyAccessToken(token, config)).toEqual({
      sub: 'user-1',
      kind: 'staff',
      role: 'agent',
    });
  });

  it('rejects a token signed with another secret', () => {
    const token = signAccessToken({ sub: 'u', kind: 'customer', role: 'customer' }, config);
    expect(() =>
      verifyAccessToken(token, { ...config, JWT_ACCESS_SECRET: 'y'.repeat(40) }),
    ).toThrow(expect.objectContaining({ code: 'INVALID_TOKEN', status: 401 }));
  });

  it('reports expired tokens with their own code', () => {
    const token = signAccessToken(
      { sub: 'u', kind: 'staff', role: 'admin' },
      { ...config, ACCESS_TOKEN_TTL: '0s' },
    );
    expect(() => verifyAccessToken(token, config)).toThrow(
      expect.objectContaining({ code: 'TOKEN_EXPIRED' }),
    );
  });

  it('rejects garbage', () => {
    expect(() => verifyAccessToken('not-a-jwt', config)).toThrow(
      expect.objectContaining({ code: 'INVALID_TOKEN' }),
    );
  });
});

describe('opaque tokens', () => {
  it('are random and hashed deterministically', () => {
    const a = generateOpaqueToken();
    expect(a).not.toBe(generateOpaqueToken());
    expect(a.length).toBeGreaterThanOrEqual(43);
    expect(hashToken(a)).toBe(hashToken(a));
    expect(hashToken(a)).not.toContain(a);
  });
});

describe('durationToMs', () => {
  it.each([
    ['30s', 30_000],
    ['15m', 900_000],
    ['12h', 43_200_000],
    ['7d', 604_800_000],
  ])('%s', (value, ms) => expect(durationToMs(value)).toBe(ms));

  it('rejects unknown formats', () => expect(() => durationToMs('1w')).toThrow());
});
