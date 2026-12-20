import { describe, expect, it } from 'vitest';
import { generateTemporaryPassword, hashPassword, verifyPassword } from './password';

describe('password hashing', () => {
  it('verifies the right password and rejects a wrong one', async () => {
    const hash = await hashPassword('Demo1234!');
    expect(hash).toMatch(/^\$argon2id\$/);
    expect(await verifyPassword(hash, 'Demo1234!')).toBe(true);
    expect(await verifyPassword(hash, 'demo1234!')).toBe(false);
  });

  it('treats a malformed hash as a wrong password', async () => {
    expect(await verifyPassword('not-a-hash', 'x')).toBe(false);
  });
});

describe('generateTemporaryPassword', () => {
  it('has 4 readable groups and passes the password rules', () => {
    const password = generateTemporaryPassword();
    expect(password).toMatch(/^[A-Za-z2-9]{4}(-[A-Za-z2-9]{4}){3}$/);
    expect(password).not.toMatch(/[0O1lI]/);
    expect(password.length).toBeGreaterThanOrEqual(8);
  });
});
