import { presignResponseSchema } from '@helpdesk/shared';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { FakeStorage, createTeam, createTicket, db, resetDb, signedIn, testApp } from './helpers';

const storage = new FakeStorage();
const app = testApp({ storage });
const api = '/api/v1';

beforeEach(resetDb);
afterAll(async () => {
  await db.$disconnect();
});

async function scenario() {
  const customer = await signedIn(app, 'customer');
  const agent = await signedIn(app, 'agent');
  const team = await createTeam([agent.id]);
  const ticket = await createTicket({ customerId: customer.id, teamId: team.id, status: 'open' });
  return { customer, agent, ticket };
}

const png = { fileName: 'Captura de pantalla (1).png', mimeType: 'image/png', size: 2048 };

/** presign → PUT (simulated) → complete, as the browser does. */
async function upload(auth: string, number: number, file = png) {
  const presigned = await request(app)
    .post(`${api}/tickets/${number}/attachments/presign`)
    .set('Authorization', auth)
    .send(file)
    .expect(201);
  const { attachment, uploadUrl } = presignResponseSchema.parse(presigned.body);
  const key = new URL(uploadUrl).pathname.slice(1);
  storage.put(key, file.size, file.mimeType);
  await request(app)
    .post(`${api}/attachments/${attachment.id}/complete`)
    .set('Authorization', auth)
    .expect(200);
  return { id: attachment.id, key };
}

describe('uploading', () => {
  it('signs a key under soporte/{env}/attachments with a sanitized name', async () => {
    const { customer, ticket } = await scenario();
    const res = await request(app)
      .post(`${api}/tickets/${ticket.number}/attachments/presign`)
      .set('Authorization', customer.auth)
      .send(png)
      .expect(201);
    const body = presignResponseSchema.parse(res.body);
    expect(body.attachment).toMatchObject({ fileName: 'Captura-de-pantalla-1.png', isImage: true });
    expect(body.uploadUrl).toContain(`soporte/dev/attachments/${ticket.id}/${body.attachment.id}-`);
    const row = await db.attachment.findUniqueOrThrow({ where: { id: body.attachment.id } });
    expect(row.status).toBe('pending');
  });

  it('rejects types and sizes outside the rules', async () => {
    const { customer, ticket } = await scenario();
    const presign = (file: object) =>
      request(app)
        .post(`${api}/tickets/${ticket.number}/attachments/presign`)
        .set('Authorization', customer.auth)
        .send(file);
    expect((await presign({ ...png, mimeType: 'text/html' })).status).toBe(400);
    expect((await presign({ ...png, size: 10 * 1024 * 1024 + 1 })).status).toBe(400);
  });

  it('refuses to complete when the bucket has nothing or something else', async () => {
    const { customer, ticket } = await scenario();
    const presigned = await request(app)
      .post(`${api}/tickets/${ticket.number}/attachments/presign`)
      .set('Authorization', customer.auth)
      .send(png)
      .expect(201);
    const { attachment, uploadUrl } = presignResponseSchema.parse(presigned.body);
    const complete = () =>
      request(app)
        .post(`${api}/attachments/${attachment.id}/complete`)
        .set('Authorization', customer.auth);

    expect((await complete()).body.error.code).toBe('UPLOAD_NOT_FOUND');

    const key = new URL(uploadUrl).pathname.slice(1);
    storage.put(key, 999_999, 'image/png');
    const mismatch = await complete();
    expect(mismatch.status).toBe(422);
    expect(mismatch.body.error.code).toBe('UPLOAD_MISMATCH');
    expect(storage.deleted).toContain(key);
    expect(await db.attachment.findUnique({ where: { id: attachment.id } })).toBeNull();
  });

  it('answers 503 when R2 is not configured', async () => {
    const noStorage = testApp();
    const customer = await signedIn(noStorage, 'customer');
    const ticket = await createTicket({ customerId: customer.id });
    const res = await request(noStorage)
      .post(`${api}/tickets/${ticket.number}/attachments/presign`)
      .set('Authorization', customer.auth)
      .send(png);
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('ATTACHMENTS_DISABLED');
    const settings = await request(noStorage).get(`${api}/settings`).expect(200);
    expect(settings.body.attachmentsEnabled).toBe(false);
  });
});

describe('sending and downloading', () => {
  it('attaches uploaded files to a message and lets both sides download them', async () => {
    const { customer, agent, ticket } = await scenario();
    const file = await upload(customer.auth, ticket.number);
    const sent = await request(app)
      .post(`${api}/tickets/${ticket.number}/messages`)
      .set('Authorization', customer.auth)
      .send({ attachmentIds: [file.id] })
      .expect(201);
    expect(sent.body.body).toBe('');
    expect(sent.body.attachments).toHaveLength(1);

    for (const auth of [customer.auth, agent.auth]) {
      const res = await request(app)
        .get(`${api}/attachments/${file.id}/download?inline=1`)
        .set('Authorization', auth)
        .expect(200);
      expect(res.body.url).toContain('inline=1');
    }
    const stranger = await signedIn(app, 'customer');
    const denied = await request(app)
      .get(`${api}/attachments/${file.id}/download`)
      .set('Authorization', stranger.auth);
    expect(denied.status).toBe(404);
  });

  it('never gives the customer files of internal notes (RF-27)', async () => {
    const { customer, agent, ticket } = await scenario();
    const file = await upload(agent.auth, ticket.number);
    await request(app)
      .post(`${api}/tickets/${ticket.number}/messages`)
      .set('Authorization', agent.auth)
      .send({ body: 'Log interno', isInternal: true, attachmentIds: [file.id] })
      .expect(201);
    const res = await request(app)
      .get(`${api}/attachments/${file.id}/download`)
      .set('Authorization', customer.auth);
    expect(res.status).toBe(404);
  });

  it('only sends files that are uploaded, own and unsent', async () => {
    const { customer, agent, ticket } = await scenario();
    const theirs = await upload(agent.auth, ticket.number);
    const res = await request(app)
      .post(`${api}/tickets/${ticket.number}/messages`)
      .set('Authorization', customer.auth)
      .send({ body: 'Mirá', attachmentIds: [theirs.id] });
    expect(res.status).toBe(400);
  });

  it('caps a message at 5 files', async () => {
    const { customer, ticket } = await scenario();
    const ids = [];
    for (let i = 0; i < 6; i++) ids.push((await upload(customer.auth, ticket.number)).id);
    const res = await request(app)
      .post(`${api}/tickets/${ticket.number}/messages`)
      .set('Authorization', customer.auth)
      .send({ attachmentIds: ids });
    expect(res.status).toBe(400);
  });

  it('deletes an unsent file and keeps a sent one', async () => {
    const { customer, ticket } = await scenario();
    const draft = await upload(customer.auth, ticket.number);
    await request(app)
      .delete(`${api}/attachments/${draft.id}`)
      .set('Authorization', customer.auth)
      .expect(204);
    expect(storage.deleted).toContain(draft.key);

    const sent = await upload(customer.auth, ticket.number);
    await request(app)
      .post(`${api}/tickets/${ticket.number}/messages`)
      .set('Authorization', customer.auth)
      .send({ attachmentIds: [sent.id] })
      .expect(201);
    const res = await request(app)
      .delete(`${api}/attachments/${sent.id}`)
      .set('Authorization', customer.auth);
    expect(res.status).toBe(409);
  });
});
