import { resolve } from 'node:path';

export interface KodoStorageConfig {
  accessKey: string;
  secretKey: string;
  bucket: string;
  region?: string;
  privateDomain: string;
  privateDomainExpiresSeconds: number;
}

export interface AppConfig {
  nodeEnv: string;
  isProduction: boolean;
  host: string;
  port: number;
  dbUrl: string;
  dbAuthToken?: string;
  storage:
    | { kind: 'local'; rootDir: string }
    | { kind: 'kodo'; config: KodoStorageConfig };
  appOrigins: string[];
  cookieSecure: boolean;
  trustProxy: boolean;
  autoSaveIntervalSeconds: number;
  sessionTtlDays: number;
  keepRevisions: number;
  maxSnapshotUncompressedBytes: number;
  maxSnapshotCompressedBytes: number;
  maxSaveRequestBytes: number;
  adminUsername: string;
}

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === '') return fallback;
  return value === 'true' || value === '1';
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Loads deployment configuration from private server environment variables.
 * Nothing here is exposed through Vite or compiled into client bundles.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env, cwd: string = process.cwd()): AppConfig {
  const nodeEnv = env.NODE_ENV || 'development';
  const isProduction = nodeEnv === 'production';
  const port = parsePositiveInt(env.PORT, 8787);
  const host = env.HOST || '0.0.0.0';

  const tursoUrl = (env.TURSO_DATABASE_URL || '').trim();
  const dbUrl = tursoUrl || 'file:' + resolve(cwd, 'data/node-factory.db');
  if (isProduction && !tursoUrl) {
    throw new Error('TURSO_DATABASE_URL is required in production');
  }
  const dbAuthToken = (env.TURSO_AUTH_TOKEN || '').trim() || undefined;
  if (isProduction && tursoUrl.startsWith('libsql://') && !dbAuthToken) {
    throw new Error('TURSO_AUTH_TOKEN is required for a remote libSQL/Turso database');
  }

  const kodoAccessKey = (env.KODO_ACCESS_KEY || '').trim();
  const kodoSecretKey = (env.KODO_SECRET_KEY || '').trim();
  const kodoBucket = (env.KODO_BUCKET || '').trim();
  const kodoRegion = (env.KODO_REGION || '').trim() || undefined;
  const kodoPrivateDomain = (env.KODO_PRIVATE_DOMAIN || '').trim();
  const anyKodo = Boolean(kodoAccessKey || kodoSecretKey || kodoBucket || kodoPrivateDomain);
  const fullKodo = Boolean(kodoAccessKey && kodoSecretKey && kodoBucket && kodoPrivateDomain);
  if (isProduction && !fullKodo) {
    throw new Error(
      'KODO_ACCESS_KEY, KODO_SECRET_KEY, KODO_BUCKET and KODO_PRIVATE_DOMAIN are required in production',
    );
  }
  if (anyKodo && !fullKodo) {
    throw new Error(
      'Incomplete Kodo configuration: set KODO_ACCESS_KEY, KODO_SECRET_KEY, KODO_BUCKET and KODO_PRIVATE_DOMAIN together',
    );
  }

  const storage: AppConfig['storage'] = fullKodo
    ? {
        kind: 'kodo',
        config: {
          accessKey: kodoAccessKey,
          secretKey: kodoSecretKey,
          bucket: kodoBucket,
          region: kodoRegion,
          privateDomain: kodoPrivateDomain,
          privateDomainExpiresSeconds: parsePositiveInt(env.KODO_PRIVATE_DOMAIN_EXPIRES, 3600),
        },
      }
    : { kind: 'local', rootDir: resolve(cwd, '.data/snapshots') };

  const origins = (env.APP_ORIGIN || '')
    .split(',')
    .map((value) => value.trim().replace(/\/$/, ''))
    .filter(Boolean);
  if (origins.length === 0 && !isProduction) {
    origins.push('http://localhost:5173', 'http://127.0.0.1:5173');
  }

  const cookieSecure = parseBoolean(env.COOKIE_SECURE, isProduction);

  return {
    nodeEnv,
    isProduction,
    host,
    port,
    dbUrl,
    dbAuthToken,
    storage,
    appOrigins: origins,
    cookieSecure,
    trustProxy: parseBoolean(env.TRUST_PROXY, false),
    autoSaveIntervalSeconds: parsePositiveInt(env.AUTO_SAVE_INTERVAL_SECONDS, 120),
    sessionTtlDays: 7,
    keepRevisions: 5,
    maxSnapshotUncompressedBytes: 5 * 1024 * 1024,
    maxSnapshotCompressedBytes: 2 * 1024 * 1024,
    maxSaveRequestBytes: 8 * 1024 * 1024,
    adminUsername: 'ghost6666',
  };
}
