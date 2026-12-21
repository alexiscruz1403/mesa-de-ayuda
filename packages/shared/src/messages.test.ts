import { describe, expect, it } from 'vitest';
import { isAllowedAttachmentType, presignAttachmentSchema } from './attachments.js';
import { sendMessageSchema } from './messages.js';

const id = '7c3f1b1e-3c1a-4e8e-9d2b-2f6f8f0a1b2c';

describe('sendMessageSchema', () => {
  it('needs a body or an attachment', () => {
    expect(sendMessageSchema.safeParse({ body: '   ' }).success).toBe(false);
    expect(sendMessageSchema.safeParse({ body: 'Hola' }).success).toBe(true);
    expect(sendMessageSchema.safeParse({ attachmentIds: [id] }).success).toBe(true);
  });

  it('defaults to a public message and caps attachments at 5', () => {
    expect(sendMessageSchema.parse({ body: 'Hola' })).toMatchObject({
      isInternal: false,
      attachmentIds: [],
    });
    expect(sendMessageSchema.safeParse({ attachmentIds: Array(6).fill(id) }).success).toBe(false);
  });
});

describe('attachments', () => {
  it('allows images, PDF, txt and zip only', () => {
    expect(isAllowedAttachmentType('image/png')).toBe(true);
    expect(isAllowedAttachmentType('application/pdf')).toBe(true);
    expect(isAllowedAttachmentType('text/html')).toBe(false);
    expect(isAllowedAttachmentType('application/x-msdownload')).toBe(false);
  });

  it('rejects files over 10 MB', () => {
    const base = { fileName: 'captura.png', mimeType: 'image/png' };
    expect(presignAttachmentSchema.safeParse({ ...base, size: 10 * 1024 * 1024 }).success).toBe(
      true,
    );
    expect(presignAttachmentSchema.safeParse({ ...base, size: 10 * 1024 * 1024 + 1 }).success).toBe(
      false,
    );
  });
});
