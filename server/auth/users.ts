import type { Client } from '@libsql/client';
import { randomUUID } from 'node:crypto';

export interface UserRecord {
  id: string;
  username: string;
  passwordHash: string;
  mustChangePassword: boolean;
  createdAt: string;
  updatedAt: string;
}

interface UserRow {
  id: string;
  username: string;
  password_hash: string;
  must_change_password: number;
  created_at: string;
  updated_at: string;
}

function rowToUser(row: UserRow): UserRecord {
  return {
    id: row.id,
    username: row.username,
    passwordHash: row.password_hash,
    mustChangePassword: Number(row.must_change_password) === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function countUsers(client: Client): Promise<number> {
  const result = await client.execute('SELECT COUNT(*) AS count FROM users');
  return Number((result.rows[0] as unknown as { count: number }).count ?? 0);
}

export async function findUserByUsername(client: Client, username: string): Promise<UserRecord | null> {
  const result = await client.execute({
    sql: 'SELECT id, username, password_hash, must_change_password, created_at, updated_at FROM users WHERE username = ? LIMIT 1',
    args: [username],
  });
  if (result.rows.length === 0) return null;
  return rowToUser(result.rows[0] as unknown as UserRow);
}

export async function findUserById(client: Client, id: string): Promise<UserRecord | null> {
  const result = await client.execute({
    sql: 'SELECT id, username, password_hash, must_change_password, created_at, updated_at FROM users WHERE id = ? LIMIT 1',
    args: [id],
  });
  if (result.rows.length === 0) return null;
  return rowToUser(result.rows[0] as unknown as UserRow);
}

export async function createUser(
  client: Client,
  input: { username: string; passwordHash: string; mustChangePassword: boolean; now?: Date },
): Promise<UserRecord> {
  const now = (input.now ?? new Date()).toISOString();
  const id = randomUUID();
  await client.execute({
    sql: 'INSERT INTO users (id, username, password_hash, must_change_password, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    args: [id, input.username, input.passwordHash, input.mustChangePassword ? 1 : 0, now, now],
  });
  return {
    id,
    username: input.username,
    passwordHash: input.passwordHash,
    mustChangePassword: input.mustChangePassword,
    createdAt: now,
    updatedAt: now,
  };
}

export async function findUserByUsernameRowOnly(client: Client, username: string): Promise<boolean> {
  return (await findUserByUsername(client, username)) !== null;
}
