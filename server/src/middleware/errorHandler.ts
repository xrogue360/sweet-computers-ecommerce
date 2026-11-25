import type { NextFunction, Request, Response } from 'express';
import type { ApiErrorBody } from '@shared/api';
import { HttpError } from '../lib/errors';
import { logger } from '../lib/logger';

export function apiNotFound(_req: Request, res: Response) {
  const body: ApiErrorBody = { error: { code: 'NOT_FOUND', message: 'API route not found.' } };
  res.status(404).json(body);
}

// Express identifies error handlers by their 4-argument signature.
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    const body: ApiErrorBody = { error: { code: err.code, message: err.message, fields: err.fields } };
    return res.status(err.status).json(body);
  }
  // Malformed JSON body from express.json()
  if (err && typeof err === 'object' && 'type' in err && (err as { type: string }).type === 'entity.parse.failed') {
    return res.status(400).json({ error: { code: 'BAD_JSON', message: 'Malformed JSON body.' } });
  }
  if (err && typeof err === 'object' && 'type' in err && (err as { type: string }).type === 'entity.too.large') {
    return res.status(413).json({ error: { code: 'TOO_LARGE', message: 'Request body too large.' } });
  }
  // Client errors raised by Express/serve-static (e.g. missing hashed asset → 404).
  const status = err && typeof err === 'object' && 'status' in err ? Number((err as { status: unknown }).status) : 0;
  if (status >= 400 && status < 500) {
    return res.status(status).json({ error: { code: status === 404 ? 'NOT_FOUND' : 'BAD_REQUEST', message: 'Request could not be served.' } });
  }
  // Order links and email links carry access tokens in the query string; keep them out of logs.
  const url = req.originalUrl.replace(/([?&](?:t|token)=)[^&]*/gi, '$1[redacted]');
  logger.error({ err, method: req.method, url }, 'unhandled error');
  const body: ApiErrorBody = {
    error: { code: 'INTERNAL', message: 'Something went wrong on our side. Please try again.' },
  };
  res.status(500).json(body);
}
