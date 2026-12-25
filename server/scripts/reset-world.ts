import 'dotenv/config';
import { loadConfig } from '../config';
import { createDatabase } from '../db/database';
import { createSnapshotStorage } from '../storage/snapshotStorage';
import { findUserByUsername } from '../auth/users';

/**
 * Maintainer-only development reset: removes the bound world and all save index
 * rows/snapshots for one account. The next bootstrap generates a new world using
 * the current generator version. The admin user and password are untouched.
 */
async function main(): Promise<void> {
  if (process.env.CONFIRM_RESET_WORLD !== 'yes') {
    console.error('Refusing to reset a world without CONFIRM_RESET_WORLD=yes.');
    process.exitCode = 1;
    return;
  }
  const config = loadConfig();
  const username = (process.env.RESET_WORLD_USERNAME || config.adminUsername).trim();
  const client = await createDatabase(config);
  const storage = createSnapshotStorage(config.storage);
  try {
    const user = await findUserByUsername(client, username);
    if (!user) {
      console.error('User not found: ' + username);
      process.exitCode = 1;
      return;
    }
    const worlds = await client.execute({
      sql: 'SELECT id FROM worlds WHERE user_id = ?',
      args: [user.id],
    });
    if (worlds.rows.length === 0) {
      console.log('No world exists for ' + username + '; nothing to reset.');
      return;
    }

    const saves = await client.execute({
      sql: 'SELECT id, snapshot_key FROM saves WHERE world_id IN (SELECT id FROM worlds WHERE user_id = ?)',
      args: [user.id],
    });
    const revisions = await client.execute({
      sql: 'SELECT object_key FROM save_revisions WHERE save_id IN (SELECT id FROM saves WHERE world_id IN (SELECT id FROM worlds WHERE user_id = ?))',
      args: [user.id],
    });
    const keys = new Set<string>();
    for (const row of saves.rows as unknown as Array<{ snapshot_key: string | null }>) {
      if (row.snapshot_key) keys.add(row.snapshot_key);
    }
    for (const row of revisions.rows as unknown as Array<{ object_key: string }>) {
      if (row.object_key) keys.add(row.object_key);
    }
    let deletedObjects = 0;
    for (const key of keys) {
      try {
        await storage.delete(key);
        deletedObjects++;
      } catch {
        console.warn('Could not delete one old snapshot object; continuing with database reset.');
      }
    }

    await client.batch(
      [
        {
          sql: 'DELETE FROM save_revisions WHERE save_id IN (SELECT id FROM saves WHERE world_id IN (SELECT id FROM worlds WHERE user_id = ?))',
          args: [user.id],
        },
        {
          sql: 'DELETE FROM saves WHERE world_id IN (SELECT id FROM worlds WHERE user_id = ?)',
          args: [user.id],
        },
        { sql: 'DELETE FROM worlds WHERE user_id = ?', args: [user.id] },
      ],
      'write',
    );
    console.log(
      'Reset world data for ' +
        username +
        ': removed ' +
        worlds.rows.length +
        ' world(s), ' +
        saves.rows.length +
        ' save index(es), ' +
        revisions.rows.length +
        ' revision row(s); cleaned ' +
        deletedObjects +
        '/' +
        keys.size +
        ' snapshot object(s).',
    );
    console.log('The next bootstrap will generate a new world with the current generator version.');
  } finally {
    client.close();
  }
}

main().catch((error: unknown) => {
  console.error('World reset failed:', error instanceof Error ? error.message : 'unknown error');
  process.exitCode = 1;
});
