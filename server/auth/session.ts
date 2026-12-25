import type { Client } from '@libsql/client';
import { createHash, randomBytes, randomUUID } from 'node:crypto';

export const SESSION_COOKIE_NAME = 'nf_session';

export interface AuthSession {
  sessionId: string;
  userId: string;
  username: string;
  mustChangePassword: boolean;
  expiresAt: string;
}

interface SessionJoinRow {
  session_id: string;
  expires_at: string;
  user_id: string;
  username: string;
  must_change_password: number;
  revoked_at: string | null;
}

export function generateSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export async function createSession(
  client: Client,
  userId: string,
  ttlDays: number,
  now: Date = new Date(),
): Promise<{ token: string; sessionId: string; expiresAt: string }> {
  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);
  const sessionId = randomUUID();
  const expiresAt = new Date(now.getTime() + ttlDays * 24 * 60 * 60 * 1000).toISOString();
  await client.execute({
    sql: 'INSERT INTO sessions (id, user_id, token_hash, expires_at, revoked_at, created_at) VALUES (?, ?, ?, ?, NULL, ?)',
    args: [sessionId, userId, tokenHash, expiresAt, now.toISOString()],
  });
  return { token, sessionId, expiresAt };
}

export async function resolveSession(
  client: Client,
  token: string,
  now: Date = new Date(),
): Promise<AuthSession | null> {
  if (!token || token.length < 20 || token.length > 200) return null;
  const tokenHash = hashSessionToken(token);
  const result = await client.execute({
    sql: `SELECT s.id AS session_id, s.expires_at, s.revoked_at, u.id AS user_id, u.username, u.must_change_password
          FROM sessions s JOIN users u ON u.id = s.user_id
          WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ?
          LIMIT 1`,
    args: [tokenHash, now.toISOString()],
  });
  if (result.rows.length === 0) return null;
  const row = result.rows[0] as unknown as SessionJoinRow;
  if (row.revoked_at) return null;
  return {
    sessionId: row.session_id,
    userId: row.user_id,
    username: row.username,
    mustChangePassword: Number(row.must_change_password) === 1,
    expiresAt: row.expires_at,
  };
}

export async function revokeSessionByToken(
  client: Client,
  token: string,
  now: Date = new Date(),
): Promise<void> {
  if (!token) return;
  const tokenHash = hashSessionToken(token);
  await client.execute({
    sql: 'UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL',
    args: [now.toISOString(), tokenHash],
  });
}

export async function revokeAllSessions(
  client: Client,
  userId: string,
  now: Date = new Date(),
): Promise<void> {
  await client.execute({
    sql: 'UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL',
    args: [now.toISOString(), userId],
  });
}
