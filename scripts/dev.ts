import 'dotenv/config';
import http from 'node:http';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { serve } from '@hono/node-server';
import { loadConfig } from '../server/config';
import { createDatabase } from '../server/db/database';
import { createSnapshotStorage } from '../server/storage/snapshotStorage';
import { createApp } from '../server/app';

const WEB_PORT = 5173;
const WEB_URL = 'http://localhost:' + WEB_PORT;

type PortState = 'free' | 'ours' | 'occupied';

let apiServer: ReturnType<typeof serve> | null = null;
let dbClient: Awaited<ReturnType<typeof createDatabase>> | null = null;
let viteChild: ChildProcess | null = null;
let shuttingDown = false;

function probe(url: string, timeoutMs = 1500): Promise<{ status: number; body: string } | null> {
  return new Promise((resolveProbe) => {
    let settled = false;
    const finish = (value: { status: number; body: string } | null) => {
      if (settled) return;
      settled = true;
      resolveProbe(value);
    };
    const request = http.get(url, { timeout: timeoutMs }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk: string) => {
        if (body.length < 20000) body += chunk;
      });
      response.on('end', () => finish({ status: response.statusCode ?? 0, body }));
      response.on('error', () => finish(null));
    });
    request.on('timeout', () => {
      request.destroy();
      finish(null);
    });
    request.on('error', () => finish(null));
  });
}

async function detectApi(port: number): Promise<PortState> {
  const result = await probe('http://127.0.0.1:' + port + '/api/auth/me');
  if (!result) return 'free';
  if (result.status === 401 || result.status === 200) return 'ours';
  return 'occupied';
}

async function detectWeb(): Promise<PortState> {
  const result = await probe('http://127.0.0.1:' + WEB_PORT + '/');
  if (!result) return 'free';
  if (result.body.includes('Node Factory') || result.body.includes('/src/main.tsx')) return 'ours';
  return 'occupied';
}

function prefixLines(stream: NodeJS.ReadableStream | null, prefix: string): void {
  if (!stream) return;
  const lines = createInterface({ input: stream });
  lines.on('line', (line) => console.log(prefix + ' ' + line));
}

async function shutdown(code = 0): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  if (viteChild && viteChild.exitCode === null && viteChild.pid) {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/pid', String(viteChild.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      viteChild.kill('SIGTERM');
    }
  }
  if (apiServer) {
    const serverToClose = apiServer;
    apiServer = null;
    await new Promise<void>((resolveClose) => {
      serverToClose.close(() => resolveClose());
    });
  }
  if (dbClient) {
    try {
      dbClient.close();
    } catch {
      // ignore close errors during shutdown
    }
    dbClient = null;
  }
  process.exit(code);
}

async function main(): Promise<void> {
  const config = loadConfig();
  const apiState = await detectApi(config.port);
  if (apiState === 'occupied') {
    console.error(
      '[api] 端口 ' + config.port + ' 已被其他服务占用，且 /api/auth/me 不是本项目的响应；请先释放该端口。',
    );
    process.exitCode = 1;
    return;
  }

  if (apiState === 'ours') {
    console.log('[api] 检测到已有 API 正在 ' + config.port + ' 端口运行，直接复用。');
  } else {
    dbClient = await createDatabase(config);
    const storage = createSnapshotStorage(config.storage);
    const app = createApp({ config, client: dbClient, storage });
    await new Promise<void>((resolveListen, rejectListen) => {
      const server = serve(
        { fetch: app.fetch, port: config.port, hostname: config.host },
        (info) => {
          console.log('[api] Node Factory API listening on http://' + config.host + ':' + info.port);
          console.log(
            '[api] Snapshot storage: ' +
              (config.storage.kind === 'kodo'
                ? 'Qiniu Kodo private bucket'
                : 'local development directory (.data/snapshots)'),
          );
          resolveListen();
        },
      );
      server.on('error', (error: Error) => rejectListen(error));
      apiServer = server;
    });
  }

  const webState = await detectWeb();
  if (webState === 'occupied') {
    console.error('[web] 端口 ' + WEB_PORT + ' 已被其他服务占用，请先释放或关闭占用该端口的程序。');
    await shutdown(1);
    return;
  }

  if (webState === 'ours') {
    console.log('[web] 检测到已有 Vite 正在 ' + WEB_PORT + ' 端口运行，直接复用：' + WEB_URL);
  } else {
    const viteBin = resolve(process.cwd(), 'node_modules/vite/bin/vite.js');
    viteChild = spawn(process.execPath, [viteBin], {
      cwd: process.cwd(),
      env: process.env,
      stdio: ['inherit', 'pipe', 'pipe'],
    });
    prefixLines(viteChild.stdout, '[web]');
    prefixLines(viteChild.stderr, '[web]');
    viteChild.on('error', (error) => {
      console.error('[web] Vite 启动失败：' + error.message);
      void shutdown(1);
    });
    viteChild.on('exit', (code) => {
      if (!shuttingDown) {
        console.log('[web] Vite 已退出（code ' + (code ?? 1) + '）');
        void shutdown(code ?? 1);
      }
    });
  }

  if (apiState === 'ours' && webState === 'ours') {
    console.log('[dev] 前端与 API 均已在运行，直接打开 ' + WEB_URL);
    return;
  }

  console.log('[dev] 开发环境已就绪：前端 ' + WEB_URL + ' → API http://127.0.0.1:' + config.port);
}

process.on('SIGINT', () => {
  console.log('\n[dev] 正在关闭开发服务...');
  void shutdown(0);
});
process.on('SIGTERM', () => {
  void shutdown(0);
});

main().catch(async (error: unknown) => {
  console.error('[dev] 启动失败：' + (error instanceof Error ? error.message : 'unknown error'));
  await shutdown(1);
});
