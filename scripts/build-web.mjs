import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const viteBin = resolve(process.cwd(), 'node_modules/vite/bin/vite.js');
const result = spawnSync(process.execPath, [viteBin, 'build', '--mode', 'production'], {
  stdio: 'inherit',
  env: { ...process.env, NODE_ENV: 'production' },
});
if (result.error) {
  console.error('Vite build failed to start:', result.error.message);
  process.exit(1);
}
process.exit(result.status ?? 1);
