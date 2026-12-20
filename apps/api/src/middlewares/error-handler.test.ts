import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AppError } from '../lib/errors';
import { testApp } from '../../tests/helpers';
import { errorHandler, notFound } from './error-handler';

function appThrowing(error: unknown) {
  const app = express();
  app.use(express.json());
  app.post('/boom', () => {
    throw error;
  });
  app.use(notFound);
  app.use(errorHandler);
  return app;
}

describe('errorHandler', () => {
  it('serializes an AppError with its status and code', async () => {
    const res = await request(
      appThrowing(new AppError(404, 'TICKET_NOT_FOUND', 'Ticket no encontrado')),
    )
      .post('/boom')
      .expect(404);
    expect(res.body).toEqual({
      error: { code: 'TICKET_NOT_FOUND', message: 'Ticket no encontrado', details: [] },
    });
  });

  it('turns a ZodError into VALIDATION_ERROR with details', async () => {
    const result = z.object({ email: z.email() }).safeParse({ email: 'nope' });
    const res = await request(appThrowing(result.error)).post('/boom').expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details[0].path).toBe('email');
  });

  it('hides unexpected errors behind a 500', async () => {
    const res = await request(appThrowing(new Error('secret stack')))
      .post('/boom')
      .expect(500);
    expect(res.body.error.code).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(res.body)).not.toContain('secret stack');
  });

  it('answers 400 INVALID_JSON for a malformed body', async () => {
    const res = await request(testApp())
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send('{"broken"')
      .expect(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });

  it('answers 404 ROUTE_NOT_FOUND for unknown routes', async () => {
    const res = await request(testApp()).get('/api/v1/nope').expect(404);
    expect(res.body.error.code).toBe('ROUTE_NOT_FOUND');
  });
});
