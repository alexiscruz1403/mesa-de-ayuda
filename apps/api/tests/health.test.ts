import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { healthResponseSchema } from '@helpdesk/shared';
import { parseEnv } from '../src/config/env';
import { createPrisma } from '../src/db/prisma';
import { testApp } from './helpers';

const env = parseEnv(process.env);
const prisma = createPrisma(env.DATABASE_URL);

afterAll(async () => {
  await prisma.$disconnect();
});

describe('GET /api/v1/health', () => {
  it('reports the real test database as up', async () => {
    const app = testApp({
      checkDb: async () => {
        await prisma.$queryRaw`SELECT 1`;
        return true;
      },
    });
    const res = await request(app).get('/api/v1/health').expect(200);
    const body = healthResponseSchema.parse(res.body);
    expect(body).toMatchObject({ status: 'ok', db: 'up', version: '0.0.0-test' });
    expect(res.headers['x-request-id']).toBeTruthy();
  });

  it('answers 503 when the database is down', async () => {
    const app = testApp({ checkDb: () => Promise.reject(new Error('connection refused')) });
    const res = await request(app).get('/api/v1/health').expect(503);
    expect(res.body).toMatchObject({ status: 'degraded', db: 'down' });
  });

  it('sets the security headers from helmet', async () => {
    const res = await request(testApp()).get('/api/v1/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('reuses a safe incoming request id', async () => {
    const res = await request(testApp()).get('/api/v1/health').set('X-Request-Id', 'abc-123');
    expect(res.headers['x-request-id']).toBe('abc-123');
  });
});
