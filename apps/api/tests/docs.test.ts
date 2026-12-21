import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { testApp } from './helpers';

const app = testApp();

describe('API docs (RNF-20)', () => {
  it('serves the OpenAPI document generated from the shared schemas', async () => {
    const res = await request(app).get('/api/v1/openapi.json').expect(200);
    expect(res.body.openapi).toBe('3.1.0');
    expect(res.body.paths['/api/v1/reports/overview'].get.parameters).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: 'from', in: 'query' })]),
    );
    expect(res.body.paths['/api/v1/tickets/{number}/messages'].post.requestBody).toBeDefined();
    expect(res.body.components.securitySchemes.bearerAuth.scheme).toBe('bearer');
  });

  it('serves Swagger UI without signing in', async () => {
    const res = await request(app).get('/api/v1/docs/').expect(200);
    expect(res.text).toContain('swagger-ui');
  });
});
