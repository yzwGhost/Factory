import { describe, expect, it } from 'vitest';
import { loadConfig } from '../server/config';

const FULL_PROD_ENV: NodeJS.ProcessEnv = {
  NODE_ENV: 'production',
  PORT: '9000',
  HOST: '0.0.0.0',
  TURSO_DATABASE_URL: 'libsql://example.turso.io',
  TURSO_AUTH_TOKEN: 'test-token-value',
  KODO_ACCESS_KEY: 'test-access-key',
  KODO_SECRET_KEY: 'test-secret-key',
  KODO_BUCKET: 'node-factory-private',
  KODO_REGION: 'z0',
  KODO_PRIVATE_DOMAIN: 'https://private.example.com',
  APP_ORIGIN: 'https://factory.example.com/',
  COOKIE_SECURE: 'true',
};

describe('server configuration', () => {
  it('uses local libSQL and filesystem snapshots in development when cloud env is empty', () => {
    const config = loadConfig({ NODE_ENV: 'development' }, 'D:/work/Factory');
    expect(config.isProduction).toBe(false);
    expect(config.dbUrl.startsWith('file:')).toBe(true);
    expect(config.storage.kind).toBe('local');
    expect(config.cookieSecure).toBe(false);
    expect(config.appOrigins).toContain('http://localhost:5173');
    expect(config.autoSaveIntervalSeconds).toBe(120);
    expect(config.keepRevisions).toBe(5);
    expect(config.maxSnapshotUncompressedBytes).toBe(5 * 1024 * 1024);
    expect(config.maxSnapshotCompressedBytes).toBe(2 * 1024 * 1024);
  });

  it('requires private Turso credentials in production and never emits secret values in errors', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' }, 'D:/work/Factory')).toThrow(/TURSO_DATABASE_URL/);
    expect(() =>
      loadConfig(
        {
          NODE_ENV: 'production',
          TURSO_DATABASE_URL: 'libsql://example.turso.io',
        },
        'D:/work/Factory',
      ),
    ).toThrow(/TURSO_AUTH_TOKEN/);
    expect(() =>
      loadConfig(
        {
          ...FULL_PROD_ENV,
          KODO_SECRET_KEY: '',
        },
        'D:/work/Factory',
      ),
    ).toThrow(/KODO_ACCESS_KEY/);
    try {
      loadConfig({ ...FULL_PROD_ENV, TURSO_AUTH_TOKEN: '' }, 'D:/work/Factory');
    } catch (error) {
      expect(String(error)).not.toContain('test-token-value');
      expect(String(error)).not.toContain('test-secret-key');
    }
  });

  it('accepts complete production configuration with Kodo private storage and secure cookies', () => {
    const config = loadConfig(FULL_PROD_ENV, 'D:/work/Factory');
    expect(config.isProduction).toBe(true);
    expect(config.port).toBe(9000);
    expect(config.cookieSecure).toBe(true);
    expect(config.appOrigins).toEqual(['https://factory.example.com']);
    expect(config.storage.kind).toBe('kodo');
    if (config.storage.kind === 'kodo') {
      expect(config.storage.config.bucket).toBe('node-factory-private');
      expect(config.storage.config.region).toBe('z0');
      expect(config.storage.config.privateDomain).toBe('https://private.example.com');
      expect(config.storage.config.privateDomainExpiresSeconds).toBe(3600);
    }
  });

  it('rejects partial cloud configuration so credentials are never silently mixed', () => {
    expect(() =>
      loadConfig(
        {
          NODE_ENV: 'development',
          KODO_ACCESS_KEY: 'only-one-value',
        },
        'D:/work/Factory',
      ),
    ).toThrow(/Incomplete Kodo configuration/);
  });
});
