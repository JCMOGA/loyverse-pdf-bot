import { pino, type Logger } from 'pino';

export type { Logger };

export function createLogger(level: string): Logger {
  return pino({
    level,
    base: undefined,
    timestamp: pino.stdTimeFunctions.isoTime,
    // Telegram initData va boshqa sirlar logga tushmasin.
    redact: {
      paths: ['req.headers.authorization', 'headers.authorization', '*.token', '*.botToken', '*.loyverseToken'],
      censor: '[yashirilgan]',
    },
  });
}
