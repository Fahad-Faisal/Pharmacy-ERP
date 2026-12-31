import { registerAs } from '@nestjs/config';

export interface AppConfig {
  nodeEnv: string;
  appName: string;
  port: number;
  host: string;
  apiPrefix: string;
  logLevel: string;
  corsOrigins: string[];
  requestBodyLimitBytes: number;
  enableSwagger: boolean;
  defaultCurrency: string;
  defaultTimezone: string;
  database: {
    url: string;
    directUrl: string;
    poolMax: number;
    ssl: boolean;
  };
  auth: {
    provider: string;
    jwtMode: 'jwks' | 'hs256' | 'hybrid';
    supabaseUrl: string;
    jwksUri: string;
    issuer: string;
    audience: string;
    jwtSecret: string;
  };
  redis: {
    enabled: boolean;
    url: string;
    keyPrefix: string;
    defaultTtlSeconds: number;
  };
  storage: {
    provider: 'local' | 'supabase';
    localDir: string;
    signedUrlTtlSeconds: number;
    maxUploadBytes: number;
    supabaseUrl: string;
    supabaseServiceRoleKey: string;
    buckets: {
      prescriptions: string;
      invoices: string;
      documents: string;
    };
  };
  outbox: {
    enabled: boolean;
    pollIntervalMs: number;
  };
}

export const appConfig = registerAs('app', (): AppConfig => {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const jwtModeRaw = (process.env.AUTH_JWT_MODE || 'hybrid').toLowerCase();
  const jwtMode: 'jwks' | 'hs256' | 'hybrid' =
    jwtModeRaw === 'jwks' || jwtModeRaw === 'hs256' ? jwtModeRaw : 'hybrid';

  const databaseUrl =
    process.env.DATABASE_URL ||
    'postgresql://postgres:postgres@localhost:5432/caregrid_erp?schema=public';

  if (nodeEnv === 'production' && !process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL must be explicitly configured in production');
  }

  return {
    nodeEnv,
    appName: process.env.APP_NAME || 'caregrid-pharmacy-erp',
    port: Number(process.env.APP_PORT || 3000),
    host: process.env.APP_HOST || '0.0.0.0',
    apiPrefix: process.env.API_PREFIX || 'api/v1',
    logLevel: process.env.LOG_LEVEL || 'info',
    corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:3000')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    requestBodyLimitBytes: Number(process.env.REQUEST_BODY_LIMIT_BYTES || 10485760),
    enableSwagger: process.env.ENABLE_SWAGGER !== 'false',
    defaultCurrency: process.env.DEFAULT_CURRENCY || 'BDT',
    defaultTimezone: process.env.DEFAULT_TIMEZONE || 'Asia/Dhaka',
    database: {
      url: databaseUrl,
      directUrl: process.env.DIRECT_DATABASE_URL || databaseUrl,
      poolMax: Number(process.env.DATABASE_POOL_MAX || 20),
      ssl: process.env.DATABASE_SSL === 'true',
    },
    auth: {
      provider: process.env.AUTH_PROVIDER || 'supabase',
      jwtMode,
      supabaseUrl: process.env.SUPABASE_URL || '',
      jwksUri: process.env.SUPABASE_JWKS_URI || '',
      issuer: process.env.SUPABASE_JWT_ISSUER || '',
      audience: process.env.SUPABASE_JWT_AUDIENCE || 'authenticated',
      jwtSecret: process.env.SUPABASE_JWT_SECRET || '',
    },
    redis: {
      enabled: process.env.REDIS_ENABLED === 'true',
      url: process.env.REDIS_URL || 'redis://localhost:6379',
      keyPrefix: process.env.REDIS_KEY_PREFIX || 'caregrid:',
      defaultTtlSeconds: Number(process.env.REDIS_DEFAULT_TTL_SECONDS || 300),
    },
    storage: {
      provider: process.env.STORAGE_PROVIDER === 'supabase' ? 'supabase' : 'local',
      localDir: process.env.STORAGE_LOCAL_DIR || '.local-storage',
      signedUrlTtlSeconds: Number(process.env.STORAGE_SIGNED_URL_TTL_SECONDS || 300),
      maxUploadBytes: Number(process.env.MAX_UPLOAD_FILE_BYTES || 10485760),
      supabaseUrl: process.env.SUPABASE_URL || '',
      supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
      buckets: {
        prescriptions:
          process.env.SUPABASE_STORAGE_BUCKET_PRESCRIPTIONS || 'caregrid-prescriptions-private',
        invoices: process.env.SUPABASE_STORAGE_BUCKET_INVOICES || 'caregrid-invoices-private',
        documents: process.env.SUPABASE_STORAGE_BUCKET_DOCUMENTS || 'caregrid-documents-private',
      },
    },
    outbox: {
      enabled: process.env.ENABLE_OUTBOX_WORKER !== 'false',
      pollIntervalMs: Number(process.env.OUTBOX_POLL_INTERVAL_MS || 5000),
    },
  };
});
