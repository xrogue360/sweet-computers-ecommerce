import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { ApiError } from './api';

/** Maps server-side field errors (from Zod on the API) onto the form; returns a general message. */
export function applyServerErrors<T extends FieldValues>(err: unknown, setError: UseFormSetError<T>): string {
  if (err instanceof ApiError) {
    if (err.fields) {
      for (const [field, messages] of Object.entries(err.fields)) {
        if (field !== '_' && messages[0]) setError(field as Path<T>, { type: 'server', message: messages[0] });
      }
    }
    return err.message;
  }
  return 'Something went wrong. Please try again.';
}
