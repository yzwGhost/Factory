import 'dotenv/config';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { serve } from '@hono/node-server';
import { loadConfig } from './config';
import { createDatabase } from './db/database';
import { createSnapshotStorage } from './storage/snapshotStorage';
import { createApp } from './app';

async function main(): Promise<void> {
  const config = loadConfig();
  const client = await createDatabase(config);
  const storage = createSnapshotStorage(config.storage);
  const distCandidate = resolve(process.cwd(), 'dist');
  const staticDir = existsSync(join(distCandidate, 'index.html')) ? distCandidate : undefined;
  const app = createApp({ config, client, storage, staticDir });

  const server = serve(
    {
      fetch: app.fetch,
      port: config.port,
      hostname: config.host,
    },
    (info) => {
      console.log('Node Factory API listening on http://' + config.host + ':' + info.port);
      console.log(
        config.storage.kind === 'kodo'
          ? 'Snapshot storage: Qiniu Kodo private bucket'
          : 'Snapshot storage: local development directory (.data/snapshots)',
      );
      if (!staticDir) {
        console.log('No built frontend found in dist/. In development open the Vite dev server URL.');
      }
    },
  );

  let shuttingDown = false;
  const shutdown = (signal: string): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log('Received ' + signal + ', shutting down...');
    server.close(() => {
      try {
        client.close();
      } finally {
        process.exit(0);
      }
    });
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((error: unknown) => {
  console.error('Node Factory server failed to start:', error instanceof Error ? error.message : 'unknown error');
  process.exit(1);
});
