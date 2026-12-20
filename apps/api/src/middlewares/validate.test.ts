import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { errorHandler } from './error-handler';
import { validate } from './validate';

const app = express();
app.use(express.json());
app.post(
  '/items/:id',
  validate({
    params: z.object({ id: z.coerce.number().int().positive() }),
    query: z.object({ limit: z.coerce.number().int().max(100).default(25) }),
    body: z.object({ name: z.string().trim().min(1) }),
  }),
  (req, res) => {
    res.json({ params: req.params, query: req.query, body: req.body });
  },
);
app.use(errorHandler);

describe('validate', () => {
  it('replaces params, query and body with the parsed values', async () => {
    const res = await request(app).post('/items/7').send({ name: '  Teclado  ' }).expect(200);
    expect(res.body).toEqual({
      params: { id: 7 },
      query: { limit: 25 },
      body: { name: 'Teclado' },
    });
  });

  it('rejects invalid input with VALIDATION_ERROR', async () => {
    const res = await request(app).post('/items/abc?limit=500').send({ name: '' }).expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.map((d: { path: string }) => d.path)).toContain('id');
  });
});
