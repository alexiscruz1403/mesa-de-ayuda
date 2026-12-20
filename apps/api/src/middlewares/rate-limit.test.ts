import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { authRateLimit } from './rate-limit';

function appWith(onlyFailures: boolean) {
  const app = express();
  app.post('/ok', authRateLimit({ enabled: true }, 2, 15, onlyFailures), (_req, res) => {
    res.status(200).end();
  });
  app.post('/fail', authRateLimit({ enabled: true }, 2, 15, onlyFailures), (_req, res) => {
    res.status(401).end();
  });
  return app;
}

describe('authRateLimit', () => {
  it('counts every request by default', async () => {
    const agent = request(appWith(false));
    await agent.post('/ok').expect(200);
    await agent.post('/ok').expect(200);
    const res = await agent.post('/ok').expect(429);
    expect(res.body.error.code).toBe('TOO_MANY_REQUESTS');
  });

  it('with onlyFailures, successful requests never use up the limit', async () => {
    const agent = request(appWith(true));
    for (let i = 0; i < 5; i++) await agent.post('/ok').expect(200);
  });

  it('with onlyFailures, failed requests still hit the limit', async () => {
    const agent = request(appWith(true));
    await agent.post('/fail').expect(401);
    await agent.post('/fail').expect(401);
    await agent.post('/fail').expect(429);
  });
});
