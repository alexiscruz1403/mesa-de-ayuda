import type { RequestHandler } from 'express';
import { Router, raw } from 'express';
import type { Logger } from 'pino';
import { AppError } from '../../lib/errors';
import type { InboundMail, InboundNotice } from '../../lib/inbound-mail';
import type { InboundService } from './inbound.service';

/**
 * `POST /webhooks/resend` (stage 7). Mounted before `express.json`: the signature covers the exact
 * bytes of the body. Without the configuration the route does not exist (404).
 */
export function inboundRoutes(deps: {
  mail: InboundMail;
  service: InboundService;
  logger: Logger;
}): Router {
  const { mail, service, logger } = deps;
  const router = Router();
  const receive: RequestHandler = async (req, res) => {
    const payload = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
    let notice: InboundNotice | null;
    try {
      notice = mail.verify(payload, {
        id: req.get('svix-id') ?? '',
        timestamp: req.get('svix-timestamp') ?? '',
        signature: req.get('svix-signature') ?? '',
      });
    } catch (error) {
      logger.warn({ err: error }, 'Webhook with an invalid signature');
      throw new AppError(401, 'INVALID_SIGNATURE', 'La firma del webhook no es válida');
    }
    const id = notice && (await service.receive(notice));
    res.json({ ok: true });
    // Apart from the answer: Resend does not wait for the ticket. The job retries what fails.
    if (id) void service.process(id);
  };
  router.post('/webhooks/resend', raw({ type: () => true, limit: '1mb' }), receive);
  return router;
}
