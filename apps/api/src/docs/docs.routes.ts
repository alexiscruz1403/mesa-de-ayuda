import { API_PREFIX } from '@helpdesk/shared';
import { Router } from 'express';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { openApiDocument } from './openapi';

/**
 * `GET /openapi.json` and Swagger UI at `/docs` (SPEC §6, RNF-20). Public: the demo is meant to be
 * explored. Swagger UI needs inline styles and data: images, so only these routes relax the CSP.
 */
export function docsRoutes(version: string): Router {
  const router = Router();
  const document = openApiDocument(version);

  router.get('/openapi.json', (_req, res) => {
    res.json(document);
  });
  // The page is served with and without the trailing slash: Next's dev rewrite strips it and
  // swagger-ui-express would redirect back. A <base> keeps the relative asset URLs working.
  const html = swaggerUi
    .generateHTML(document, {
      customSiteTitle: 'Mesa de ayuda API',
      customfavIcon: '/favicon.ico',
      swaggerOptions: { persistAuthorization: true, docExpansion: 'none', tagsSorter: 'alpha' },
    })
    .replace('<head>', `<head><base href="${API_PREFIX}/docs/">`);
  const csp = helmet({
    contentSecurityPolicy: {
      directives: {
        'script-src': ["'self'"],
        'style-src': ["'self'", "'unsafe-inline'"],
        'img-src': ["'self'", 'data:'],
      },
    },
  });
  router.get('/docs', csp, (_req, res) => {
    res.type('html').send(html);
  });
  router.use('/docs', csp, swaggerUi.serveFiles(document));
  return router;
}
