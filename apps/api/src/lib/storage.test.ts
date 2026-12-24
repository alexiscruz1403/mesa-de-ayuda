import { type IncomingMessage, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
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
    // One foreign key is enough to delete nothing (backups and the other projects share the bucket).
    for (const foreign of [
      'boleteria/prod/logo.png',
      'backups/soporte/db.dump',
      'soporte/dev/attachments/a.png',
      'soporte/prod/../dev/a.png',
    ]) {
      await expect(
        storage!.deleteMany(['soporte/prod/attachments/a.png', foreign]),
      ).rejects.toBeInstanceOf(AppError);
    }
  });
});

describe('cleaning the bucket', () => {
  const read = async (req: IncomingMessage) => {
    let body = '';
    for await (const chunk of req) body += String(chunk);
    return body;
  };

  it('lists every page of its own prefix and deletes by batches', async () => {
    const asked: URLSearchParams[] = [];
    const deleted: string[] = [];
    const batches: number[] = [];
    let fail = false;
    const server = createServer((req, res) => {
      void (async () => {
        const { searchParams } = new URL(req.url!, 'http://bucket');
        const body = await read(req);
        res.setHeader('Content-Type', 'application/xml');
        if (req.method === 'POST') {
          const keys = [...body.matchAll(/<Key>(.+?)<\/Key>/g)].map((match) => match[1]!);
          deleted.push(...keys);
          batches.push(keys.length);
          const error = `<Error><Key>${keys[0]}</Key><Code>InternalError</Code></Error>`;
          return res.end(`<DeleteResult>${fail ? error : ''}</DeleteResult>`);
        }
        asked.push(searchParams);
        const second = searchParams.has('continuation-token');
        res.end(
          `<ListBucketResult><IsTruncated>${!second}</IsTruncated>` +
            (second ? '' : '<NextContinuationToken>next</NextContinuationToken>') +
            `<Contents><Key>soporte/dev/attachments/${second ? 'b' : 'a'}.png</Key>` +
            '<LastModified>2026-11-10T03:00:00.000Z</LastModified></Contents></ListBucketResult>',
        );
      })();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const { port } = server.address() as AddressInfo;
      const storage = createStorage(
        parseEnv({
          DATABASE_URL: 'postgresql://u:p@localhost:5434/helpdesk',
          // An IP address as endpoint keeps the bucket in the path.
          R2_ENDPOINT: `http://127.0.0.1:${port}`,
          R2_BUCKET: 'portfolio',
          R2_ACCESS_KEY_ID: 'id',
          R2_SECRET_ACCESS_KEY: 'secret',
        }),
      )!;
      const objects = await storage.list();
      expect(objects.map((object) => object.key)).toEqual([
        'soporte/dev/attachments/a.png',
        'soporte/dev/attachments/b.png',
      ]);
      expect(objects[0]!.modifiedAt).toEqual(new Date('2026-11-10T03:00:00Z'));
      expect(asked.map((query) => query.get('prefix'))).toEqual(['soporte/dev/', 'soporte/dev/']);

      const keys = Array.from({ length: 1001 }, (_, i) => `soporte/dev/attachments/${i}.png`);
      await storage.deleteMany(keys);
      expect(batches).toEqual([1000, 1]);
      expect(deleted).toEqual(keys);
      await storage.deleteMany([]);
      expect(batches).toHaveLength(2);
      await expect(storage.deleteMany(['soporte/dev/../prod/a.png'])).rejects.toThrow();
      expect(batches).toHaveLength(2);

      fail = true;
      await expect(storage.deleteMany(keys.slice(0, 1))).rejects.toThrow(/InternalError/);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });
});
