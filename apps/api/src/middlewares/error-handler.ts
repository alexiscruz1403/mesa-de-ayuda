import type { ApiError } from '@helpdesk/shared';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { AppError, NotFoundError } from '../lib/errors';

function body(code: string, message: string, details: ApiError['error']['details'] = []): ApiError {
  return { error: { code, message, details } };
}

/** Any route not matched before this one. */
export const notFound: RequestHandler = (req, _res, next) => {
  next(new NotFoundError('ROUTE_NOT_FOUND', `No existe la ruta ${req.method} ${req.path}`));
};

/** Turns every error into the uniform JSON body of SPEC §5.3. */
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof AppError) {
    res.status(err.status).json(body(err.code, err.message, err.details));
    return;
  }
  if (err instanceof ZodError) {
    const details = err.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    }));
    res.status(400).json(body('VALIDATION_ERROR', 'Revisá los datos enviados', details));
    return;
  }
  // Errors raised by body-parser (malformed JSON, body too large…) carry a status and a type.
  const status = (err as { status?: number }).status;
  const type = (err as { type?: string }).type;
  if (type === 'entity.parse.failed') {
    res.status(400).json(body('INVALID_JSON', 'El cuerpo de la solicitud no es JSON válido'));
    return;
  }
  if (type === 'entity.too.large') {
    res
      .status(413)
      .json(body('PAYLOAD_TOO_LARGE', 'El cuerpo de la solicitud es demasiado grande'));
    return;
  }
  if (status && status >= 400 && status < 500) {
    res.status(status).json(body('BAD_REQUEST', 'La solicitud no es válida'));
    return;
  }
  req.log?.error({ err }, 'Unhandled error');
  res.status(500).json(body('INTERNAL_ERROR', 'Ocurrió un error inesperado. Probá de nuevo.'));
};
