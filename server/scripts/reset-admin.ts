import 'dotenv/config';
import { loadConfig } from '../config';
import { createDatabase } from '../db/database';
import { resetAdminPassword } from '../services/adminService';

/**
 * Maintainer-only recovery command. It resets the preset account password,
 * revokes all sessions and forces a password change; the bound world is untouched.
 */
async function main(): Promise<void> {
  const config = loadConfig();
  const newPassword = process.env.ADMIN_RESET_PASSWORD;
  if (!newPassword) {
    console.error('ADMIN_RESET_PASSWORD is required for admin password reset.');
    process.exitCode = 1;
    return;
  }
  const client = await createDatabase(config);
  try {
    const changed = await resetAdminPassword(client, config.adminUsername, newPassword);
    if (!changed) {
      console.error('Admin account does not exist; run init:admin first.');
      process.exitCode = 1;
      return;
    }
    console.log('Admin password reset. All sessions were revoked and a password change is required at next login.');
  } finally {
    client.close();
  }
}

main().catch((error: unknown) => {
  console.error('Admin password reset failed:', error instanceof Error ? error.message : 'unknown error');
  process.exitCode = 1;
});
