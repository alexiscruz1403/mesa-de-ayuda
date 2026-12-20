import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { ApiRequestError } from './api-client';

/**
 * Puts the API validation details on their fields and sets the message for the whole form on `root.server` (RHF clears it on the next submit or reset) and returns it
 * (null when every problem landed on a field).
 */
export function applyApiError<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
  fields: readonly Path<T>[],
): string | null {
  if (!(error instanceof ApiRequestError)) {
    const message = 'Ocurrió un error inesperado. Probá de nuevo.';
    setError('root.server' as Path<T>, { message });
    return message;
  }
  let placed = 0;
  for (const detail of error.details) {
    if ((fields as readonly string[]).includes(detail.path)) {
      setError(detail.path as Path<T>, { message: detail.message });
      placed++;
    }
  }
  const message = placed > 0 && placed === error.details.length ? null : error.message;
  if (message) setError('root.server' as Path<T>, { message });
  return message;
}
