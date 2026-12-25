import { mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { serve } from '@hono/node-server';
import { loadConfig } from '../../server/config';
import { createDatabase } from '../../server/db/database';
import { createApp } from '../../server/app';
import { createSnapshotStorage } from '../../server/storage/snapshotStorage';
import { initializeAdmin } from '../../server/services/adminService';
import { E2E_INITIAL_PASSWORD } from './constants';

const port = Number(process.env.PORT ?? '8791');
const host = process.env.HOST ?? '127.0.0.1';
const baseUrl = 'http://' + host + ':' + port;
const e2eDir = resolve(process.cwd(), '.data/e2e');
rmSync(e2eDir, { recursive: true, force: true });
mkdirSync(e2eDir, { recursive: true });

const config = loadConfig(
  {
    ...process.env,
    NODE_ENV: 'test',
    PORT: String(port),
    HOST: host,
    TURSO_DATABASE_URL: 'file:' + resolve(e2eDir, 'e2e.db').replace(/\\/g, '/'),
    TURSO_AUTH_TOKEN: '',
    KODO_ACCESS_KEY: '',
    KODO_SECRET_KEY: '',
    KODO_BUCKET: '',
    KODO_REGION: '',
    KODO_PRIVATE_DOMAIN: '',
    APP_ORIGIN: baseUrl,
    COOKIE_SECURE: 'false',
    TRUST_PROXY: 'false',
  },
  process.cwd(),
);
config.storage = { kind: 'local', rootDir: resolve(e2eDir, 'snapshots') };
config.appOrigins = [baseUrl];
config.cookieSecure = false;

const client = await createDatabase(config);
await initializeAdmin(client, config.adminUsername, E2E_INITIAL_PASSWORD, new Date());
const storage = createSnapshotStorage(config.storage);
const app = createApp({
  config,
  client,
  storage,
  staticDir: resolve(process.cwd(), 'dist'),
});

serve({ fetch: app.fetch, port, hostname: host }, (info) => {
  console.log('E2E server listening on ' + baseUrl + ' (port ' + info.port + ')');
});
