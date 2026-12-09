import pino from 'pino';
import { serverConfig } from './config.js';

/**
 * Structured JSON logger for the console server.
 *
 * One line per event, with a level and fields, so logs can be shipped to Loki
 * (the stack already runs Alloy and Loki) and filtered without regexes.
 * Secrets are masked by path, as a second line of defence after the rule that
 * code never logs them in the first place.
 */
export const logger = pino({
  level: serverConfig.logLevel(),
  base: { service: 'siftlake-console' },
  redact: {
    paths: [
      'password',
      '*.password',
      'secret',
      '*.secret',
      'token',
      '*.token',
      'apiKey',
      '*.apiKey',
      'authorization',
      '*.authorization',
      'req.headers.authorization',
      'req.headers.cookie',
      'req.headers["x-api-key"]',
      'databaseUrl',
      '*.databaseUrl',
    ],
    censor: '[REDACTED]',
  },
});
