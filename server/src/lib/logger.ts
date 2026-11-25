import pino from 'pino';
import { env, isTest } from '../config/env';

/**
 * JSON logs to stdout — cPanel/Passenger writes them to the app's log file (stderr.log).
 * Keep LOG_LEVEL=info in production to respect disk quotas on shared hosting.
 */
export const logger = pino({
  level: isTest ? 'silent' : env.LOG_LEVEL,
  redact: {
    paths: ['req.headers.cookie', 'req.headers.authorization', '*.password', '*.passwordHash', '*.token'],
    censor: '[redacted]',
  },
});
