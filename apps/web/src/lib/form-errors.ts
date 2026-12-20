import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { ApiRequestError } from './api-client';

/**
 * Puts the API validation details on their fields and returns the message for the whole form
 * (null when every problem landed on a field).
 */
export function applyApiError<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
  fields: readonly Path<T>[],
): string | null {
  if (!(error instanceof ApiRequestError)) return 'Ocurrió un error inesperado. Probá de nuevo.';
  let placed = 0;
  for (const detail of error.details) {
    if ((fields as readonly string[]).includes(detail.path)) {
      setError(detail.path as Path<T>, { message: detail.message });
      placed++;
    }
  }
  return placed > 0 && placed === error.details.length ? null : error.message;
}
