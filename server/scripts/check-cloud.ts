import 'dotenv/config';
import { loadConfig } from '../config';
import { createDatabase } from '../db/database';
import { createSnapshotStorage } from '../storage/snapshotStorage';

async function main(): Promise<void> {
  const checkedVariables = [
    'TURSO_DATABASE_URL',
    'TURSO_AUTH_TOKEN',
    'KODO_ACCESS_KEY',
    'KODO_SECRET_KEY',
    'KODO_BUCKET',
    'KODO_PRIVATE_DOMAIN',
  ];
  const present = checkedVariables.filter((name) => Boolean(process.env[name]?.trim()));
  const missing = checkedVariables.filter((name) => !process.env[name]?.trim());
  console.log('Node Factory cloud configuration check');
  console.log('- Variables present: ' + (present.length > 0 ? present.join(', ') : '(none)'));
  console.log('- Variables missing/empty: ' + (missing.length > 0 ? missing.join(', ') : '(none)'));
  console.log('- KODO_REGION: ' + (process.env.KODO_REGION?.trim() ? 'configured' : 'empty (SDK auto-query)'));
  if (missing.length > 0) {
    console.log('- Hint: KODO_PRIVATE_DOMAIN is the bucket domain shown in Qiniu Kodo -> 空间 -> 域名管理; include http:// or https:// and no trailing slash.');
  }

  const config = loadConfig();
  console.log('- NODE_ENV: ' + config.nodeEnv);
  console.log(
    '- Database target: ' +
      (config.dbUrl.startsWith('file:') ? 'local libSQL file (development fallback)' : 'remote Turso/libSQL'),
  );
  console.log(
    '- Snapshot storage: ' +
      (config.storage.kind === 'kodo' ? 'Qiniu Kodo private bucket' : 'local filesystem (development fallback)'),
  );
  console.log('- Cookie Secure: ' + (config.cookieSecure ? 'enabled' : 'disabled'));
  console.log('- App origins: ' + (config.appOrigins.join(', ') || '(request origin fallback)'));

  const client = await createDatabase(config);
  try {
    await client.execute('SELECT 1 AS ok');
    const result = await client.execute('SELECT COUNT(*) AS count FROM users');
    const users = Number((result.rows[0] as unknown as { count: number }).count ?? 0);
    console.log('Turso/libSQL connection and schema migration: OK');
    console.log('- Existing user rows: ' + users);
  } finally {
    client.close();
  }

  if (config.storage.kind !== 'kodo') {
    console.log('Kodo smoke test skipped: Kodo is not configured in this environment.');
    return;
  }

  const storage = createSnapshotStorage(config.storage);
  const key =
    'saves/cloud-check/00000000/0-cloud-check-' + Date.now() + '.json.gz';
  const payload = Buffer.from(
    JSON.stringify({ check: 'node-factory-kodo-smoke-test', at: new Date().toISOString() }),
  );
  try {
    await storage.put(key, payload);
    const downloaded = await storage.get(key);
    if (!downloaded.equals(payload)) {
      throw new Error('Kodo round-trip content mismatch');
    }
    console.log('Kodo upload + private-domain download: OK');
  } finally {
    try {
      await storage.delete(key);
      console.log('Kodo smoke object cleanup: OK');
    } catch (error) {
      console.error(
        'Kodo smoke object cleanup failed: ' + (error instanceof Error ? error.message : 'unknown error'),
      );
      process.exitCode = 1;
    }
  }
}

main().catch((error: unknown) => {
  console.error(
    'Cloud check failed: ' + (error instanceof Error ? error.message : 'unknown error'),
  );
  process.exitCode = 1;
});
