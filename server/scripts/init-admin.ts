import 'dotenv/config';
import { loadConfig } from '../config';
import { createDatabase } from '../db/database';
import { initializeAdmin } from '../services/adminService';

async function main(): Promise<void> {
  const config = loadConfig();
  const initialPassword = process.env.ADMIN_INITIAL_PASSWORD;
  if (!initialPassword) {
    console.error('ADMIN_INITIAL_PASSWORD is required for admin initialization.');
    process.exitCode = 1;
    return;
  }
  const client = await createDatabase(config);
  try {
    const result = await initializeAdmin(client, config.adminUsername, initialPassword);
    if (result.created) {
      console.log(
        'Initial admin account "' + config.adminUsername + '" created. A password change is required on first login.',
      );
    } else {
      console.log('Admin account already exists; nothing was changed. Use reset:admin only when authorized.');
    }
  } finally {
    client.close();
  }
}

main().catch((error: unknown) => {
  console.error('Admin initialization failed:', error instanceof Error ? error.message : 'unknown error');
  process.exitCode = 1;
});
