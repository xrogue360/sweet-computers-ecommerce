import type { z } from 'zod';
import { badRequest } from '../lib/errors';

/** Parses input with a Zod schema, throwing a 400 with per-field messages on failure. */
export function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const fields: Record<string, string[]> = {};
  for (const issue of result.error.issues) {
    const k = issue.path.join('.') || '_';
    (fields[k] ??= []).push(issue.message);
  }
  throw badRequest('Please check the highlighted fields.', fields);
}
