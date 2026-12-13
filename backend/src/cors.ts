import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface.js';

const DEFAULT_DEV_ORIGINS = ['http://localhost:5173'];

export function buildCorsOptions(
  rawOrigins?: string,
  nodeEnv = process.env.NODE_ENV,
): CorsOptions {
  const isProd = nodeEnv === 'production';
  const parsed = (rawOrigins ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0 && origin !== '*');

  const allowedOrigins = new Set<string>(
    parsed.length > 0 ? parsed : isProd ? [] : DEFAULT_DEV_ORIGINS,
  );

  return {
    origin: (origin, callback) => {
      // Allow same-origin / non-browser requests (no Origin header) or explicit matches.
      if (!origin || allowedOrigins.has(origin)) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  };
}
