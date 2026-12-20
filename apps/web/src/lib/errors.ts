import { ApiRequestError } from './api-client';

/** Message for a toast after a failed mutation. */
export function errorMessage(error: unknown): string {
  return error instanceof ApiRequestError
    ? error.message
    : 'Ocurrió un error inesperado. Probá de nuevo.';
}
