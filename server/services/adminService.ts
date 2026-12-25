import type { Client } from '@libsql/client';
import { hashPassword } from '../auth/password';
import { revokeAllSessions } from '../auth/session';
import { createUser, findUserByUsername, findUserById } from '../auth/users';

export interface AdminInitResult {
  created: boolean;
  userId?: string;
}

/**
 * Creates the single preset admin account once. Existing accounts are never overwritten.
 */
export async function initializeAdmin(
  client: Client,
  username: string,
  initialPassword: string,
  now: Date = new Date(),
): Promise<AdminInitResult> {
  const existing = await findUserByUsername(client, username);
  if (existing) return { created: false, userId: existing.id };
  if (!initialPassword) throw new Error('Initial password must not be empty');
  const passwordHash = await hashPassword(initialPassword);
  try {
    const user = await createUser(client, {
      username,
      passwordHash,
      mustChangePassword: true,
      now,
    });
    return { created: true, userId: user.id };
  } catch (error) {
    const raced = await findUserByUsername(client, username);
    if (raced) return { created: false, userId: raced.id };
    throw error;
  }
}

/**
 * Maintainer-only password reset: re-hashes a new password, forces change on next login
 * and revokes every existing session. Never changes the bound world.
 */
export async function resetAdminPassword(
  client: Client,
  username: string,
  newPassword: string,
  now: Date = new Date(),
): Promise<boolean> {
  const user = await findUserByUsername(client, username);
  if (!user) return false;
  if (!newPassword) throw new Error('New password must not be empty');
  const passwordHash = await hashPassword(newPassword);
  await client.execute({
    sql: 'UPDATE users SET password_hash = ?, must_change_password = 1, updated_at = ? WHERE id = ?',
    args: [passwordHash, now.toISOString(), user.id],
  });
  await revokeAllSessions(client, user.id, now);
  return true;
}

export async function userExists(client: Client, userId: string): Promise<boolean> {
  return (await findUserById(client, userId)) !== null;
}
