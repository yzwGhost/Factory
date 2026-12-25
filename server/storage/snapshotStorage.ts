import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { createRequire } from 'node:module';
import type { AppConfig, KodoStorageConfig } from '../config';

export interface SnapshotStorage {
  put(key: string, data: Buffer): Promise<void>;
  get(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
}

const SAFE_KEY = /^saves\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\/[0-9]+-[A-Za-z0-9._-]+\.json\.gz$/;

export function assertSafeSnapshotKey(key: string): void {
  if (!SAFE_KEY.test(key) || key.includes('..')) {
    throw new Error('Invalid snapshot object key');
  }
}

/** Filesystem storage used only for local development and tests. */
export class LocalSnapshotStorage implements SnapshotStorage {
  private readonly root: string;

  constructor(rootDir: string) {
    this.root = resolve(rootDir);
  }

  private resolveKey(key: string): string {
    assertSafeSnapshotKey(key);
    const full = resolve(this.root, ...key.split('/'));
    if (full !== this.root && !full.startsWith(this.root + sep)) {
      throw new Error('Snapshot key escapes storage root');
    }
    return full;
  }

  async put(key: string, data: Buffer): Promise<void> {
    const full = this.resolveKey(key);
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, data);
  }

  async get(key: string): Promise<Buffer> {
    return readFile(this.resolveKey(key));
  }

  async delete(key: string): Promise<void> {
    try {
      await unlink(this.resolveKey(key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
}

interface QiniuConfigInstance {
  useHttpsDomain: boolean;
  zone?: unknown;
}

interface QiniuSdk {
  auth: { digest: { Mac: new (accessKey: string, secretKey: string) => unknown } };
  conf: { Config: new (options?: Record<string, unknown>) => QiniuConfigInstance };
  rs: {
    PutPolicy: new (options: Record<string, unknown>) => { uploadToken(mac: unknown): string };
    BucketManager: new (
      mac: unknown,
      config: QiniuConfigInstance,
    ) => {
      delete(bucket: string, key: string, callback?: unknown): Promise<unknown>;
      privateDownloadUrl(domain: string, key: string, deadline: number): string;
    };
  };
  form_up: {
    PutExtra: new () => unknown;
    FormUploader: new (config: QiniuConfigInstance) => {
      putStream(
        token: string,
        key: string,
        stream: NodeJS.ReadableStream,
        extra: unknown,
        callback?: (error: unknown, body: unknown, info?: { statusCode?: number }) => void,
      ): Promise<unknown>;
    };
  };
  zone: Record<string, unknown>;
}

function loadQiniuSdk(): QiniuSdk {
  const require = createRequire(import.meta.url);
  return require('qiniu') as QiniuSdk;
}

const REGION_ZONE_MAP: Record<string, string> = {
  z0: 'Zone_z0',
  z1: 'Zone_z1',
  z2: 'Zone_z2',
  na0: 'Zone_na0',
  as0: 'Zone_as0',
  'cn-east-2': 'Zone_cn_east_2',
};

/** Qiniu Kodo private-bucket adapter. Credentials stay on the server. */
export class KodoSnapshotStorage implements SnapshotStorage {
  private readonly config: KodoStorageConfig;
  private readonly sdk: QiniuSdk;
  private readonly clientConfig: QiniuConfigInstance;
  private readonly mac: unknown;
  private readonly bucketManager: {
    delete(bucket: string, key: string, callback?: unknown): Promise<unknown>;
    privateDownloadUrl(domain: string, key: string, deadline: number): string;
  };
  private readonly uploader: {
    putStream(
      token: string,
      key: string,
      stream: NodeJS.ReadableStream,
      extra: unknown,
      callback?: (error: unknown, body: unknown, info?: { statusCode?: number }) => void,
    ): Promise<unknown>;
  };

  constructor(config: KodoStorageConfig) {
    this.config = config;
    this.sdk = loadQiniuSdk();
    let zone: unknown;
    if (config.region) {
      const zoneKey = REGION_ZONE_MAP[config.region] ?? (config.region.startsWith('Zone_') ? config.region : undefined);
      if (!zoneKey || !this.sdk.zone[zoneKey]) {
        throw new Error('Unsupported KODO_REGION value');
      }
      zone = this.sdk.zone[zoneKey];
    }
    this.clientConfig = new this.sdk.conf.Config({ useHttpsDomain: true, zone });
    this.mac = new this.sdk.auth.digest.Mac(config.accessKey, config.secretKey);
    this.bucketManager = new this.sdk.rs.BucketManager(this.mac, this.clientConfig);
    this.uploader = new this.sdk.form_up.FormUploader(this.clientConfig);
  }

  async put(key: string, data: Buffer): Promise<void> {
    assertSafeSnapshotKey(key);
    const policy = new this.sdk.rs.PutPolicy({
      scope: this.config.bucket + ':' + key,
      expires: 3600,
      insertOnly: 1,
    });
    const uploadToken = policy.uploadToken(this.mac);
    const { Readable } = await import('node:stream');
    const extra = new this.sdk.form_up.PutExtra();
    await new Promise<void>((resolvePromise, rejectPromise) => {
      const returned = this.uploader.putStream(
        uploadToken,
        key,
        Readable.from(data),
        extra,
        (error, _body, info) => {
          if (error) {
            rejectPromise(new Error('Kodo upload failed'));
            return;
          }
          if (info && info.statusCode !== undefined && info.statusCode !== 200) {
            rejectPromise(new Error('Kodo upload failed with status ' + info.statusCode));
            return;
          }
          resolvePromise();
        },
      );
      if (returned && typeof (returned as Promise<unknown>).catch === 'function') {
        (returned as Promise<unknown>).catch(() => {
          rejectPromise(new Error('Kodo upload failed'));
        });
      }
    });
  }

  async get(key: string): Promise<Buffer> {
    assertSafeSnapshotKey(key);
    const deadline = Math.floor(Date.now() / 1000) + this.config.privateDomainExpiresSeconds;
    const url = this.bucketManager.privateDownloadUrl(this.config.privateDomain, key, deadline);
    let response: Response;
    try {
      response = await fetch(url);
    } catch {
      throw new Error('Kodo download request failed');
    }
    if (!response.ok) {
      throw new Error('Kodo download failed with status ' + response.status);
    }
    const arrayBuffer = await response.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }

  async delete(key: string): Promise<void> {
    assertSafeSnapshotKey(key);
    try {
      await this.bucketManager.delete(this.config.bucket, key);
    } catch (error) {
      const status =
        (error as { statusCode?: number; code?: number }).statusCode ??
        (error as { code?: number }).code;
      // 612 means "no such file or entry" in Qiniu Kodo; deleting is idempotent.
      if (status === 612) return;
      throw new Error('Kodo delete failed');
    }
  }
}

export function createSnapshotStorage(config: AppConfig['storage']): SnapshotStorage {
  if (config.kind === 'kodo') return new KodoSnapshotStorage(config.config);
  return new LocalSnapshotStorage(config.rootDir);
}
