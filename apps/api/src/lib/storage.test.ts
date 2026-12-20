import { describe, expect, it } from 'vitest';
import { parseEnv } from '../config/env';
import { AppError } from './errors';
import { assertOwnKey, buildKey, createStorage, keyRoot, sanitizeFileName } from './storage';

describe('keyRoot', () => {
  it('separates development and production under the project prefix', () => {
    expect(keyRoot('soporte', 'development')).toBe('soporte/dev');
    expect(keyRoot('soporte', 'test')).toBe('soporte/dev');
    expect(keyRoot('soporte', 'production')).toBe('soporte/prod');
  });
});

describe('buildKey', () => {
  it('joins the segments under the root', () => {
    expect(buildKey('soporte/prod', 'attachments', 't1', 'a1-factura.pdf')).toBe(
      'soporte/prod/attachments/t1/a1-factura.pdf',
    );
  });

  it.each(['', '../boleteria', 'a/b', '.hidden', 'x..y'])('rejects the segment "%s"', (segment) => {
    expect(() => buildKey('soporte/dev', segment)).toThrow();
  });

  it('needs at least one segment', () => {
    expect(() => buildKey('soporte/dev')).toThrow();
  });
});

describe('assertOwnKey', () => {
  it('accepts keys inside the project root', () => {
    expect(() => assertOwnKey('soporte/dev', 'soporte/dev/avatars/u1/x.webp')).not.toThrow();
  });

  it.each([
    'gastronomia/dev/file.png',
    'soporte/prod/file.png',
    'soporte/devil/file.png',
    'soporte/dev/../../boleteria/x',
    'soporte/dev//x',
  ])('rejects "%s"', (key) => {
    expect(() => assertOwnKey('soporte/dev', key)).toThrow(AppError);
  });
});

describe('sanitizeFileName', () => {
  it.each([
    ['Factura Diciembre.PDF', 'Factura-Diciembre.pdf'],
    ['captura de pantalla (1).png', 'captura-de-pantalla-1.png'],
    ['../../etc/passwd', 'passwd'],
    ['C:\\Users\\ana\\informe técnico.docx', 'informe-tecnico.docx'],
    ['.env', 'env'],
    ['???.txt', 'archivo.txt'],
  ])('%s → %s', (input, expected) => {
    expect(sanitizeFileName(input)).toBe(expected);
  });

  it('caps the length and keeps the extension', () => {
    const name = sanitizeFileName(`${'a'.repeat(300)}.zip`);
    expect(name.length).toBeLessThanOrEqual(120);
    expect(name.endsWith('.zip')).toBe(true);
  });
});

describe('createStorage', () => {
  const base = { DATABASE_URL: 'postgresql://u:p@localhost:5434/helpdesk' };

  it('is disabled without R2 credentials', () => {
    expect(createStorage(parseEnv(base))).toBeNull();
  });

  it('roots every key at soporte/{env}', async () => {
    const storage = createStorage(
      parseEnv({
        ...base,
        NODE_ENV: 'production',
        JWT_ACCESS_SECRET: 'x'.repeat(32),
        JWT_REFRESH_SECRET: 'y'.repeat(32),
        R2_ACCOUNT_ID: 'acc',
        R2_BUCKET: 'portfolio',
        R2_ACCESS_KEY_ID: 'id',
        R2_SECRET_ACCESS_KEY: 'secret',
      }),
    );
    expect(storage?.root).toBe('soporte/prod');
    expect(storage?.key('branding', 'logo-1.png')).toBe('soporte/prod/branding/logo-1.png');
    const { url } = await storage!.presignUpload({
      key: 'soporte/prod/branding/logo-1.png',
      contentType: 'image/png',
      contentLength: 10,
    });
    expect(url).toContain('acc.r2.cloudflarestorage.com');
    await expect(storage!.presignDownload('boleteria/prod/secret.pdf')).rejects.toBeInstanceOf(
      AppError,
    );
  });
});
