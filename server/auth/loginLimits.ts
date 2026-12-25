import type { Client } from '@libsql/client';

export const LOGIN_FAILURE_WINDOW_MS = 15 * 60 * 1000;
export const LOGIN_LOCK_THRESHOLD = 5;
export const LOGIN_BASE_LOCK_MS = 15 * 1000;
export const LOGIN_MAX_LOCK_MS = 15 * 60 * 1000;

interface LoginLimitRow {
  scope_key: string;
  failed_count: number;
  window_start: string;
  locked_until: string | null;
}

export function lockDurationMsForFailureCount(failedCount: number): number {
  if (failedCount < LOGIN_LOCK_THRESHOLD) return 0;
  const exponent = Math.min(failedCount - LOGIN_LOCK_THRESHOLD, 6);
  return Math.min(LOGIN_MAX_LOCK_MS, LOGIN_BASE_LOCK_MS * 2 ** exponent);
}

export interface LoginLimitCheck {
  locked: boolean;
  retryAfterSeconds: number;
  lockedUntil: string | null;
}

export async function checkLoginLimit(
  client: Client,
  scopeKey: string,
  now: Date = new Date(),
): Promise<LoginLimitCheck> {
  const result = await client.execute({
    sql: 'SELECT scope_key, failed_count, window_start, locked_until FROM login_limits WHERE scope_key = ? LIMIT 1',
    args: [scopeKey],
  });
  if (result.rows.length === 0) return { locked: false, retryAfterSeconds: 0, lockedUntil: null };
  const row = result.rows[0] as unknown as LoginLimitRow;
  if (row.locked_until) {
    const lockedUntilMs = new Date(row.locked_until).getTime();
    if (lockedUntilMs > now.getTime()) {
      return {
        locked: true,
        retryAfterSeconds: Math.max(1, Math.ceil((lockedUntilMs - now.getTime()) / 1000)),
        lockedUntil: row.locked_until,
      };
    }
  }
  return { locked: false, retryAfterSeconds: 0, lockedUntil: null };
}

export async function recordLoginFailure(
  client: Client,
  scopeKey: string,
  now: Date = new Date(),
): Promise<LoginLimitCheck> {
  const result = await client.execute({
    sql: 'SELECT scope_key, failed_count, window_start, locked_until FROM login_limits WHERE scope_key = ? LIMIT 1',
    args: [scopeKey],
  });
  let failedCount = 1;
  let windowStart = now.getTime();
  if (result.rows.length > 0) {
    const row = result.rows[0] as unknown as LoginLimitRow;
    const previousWindowStart = new Date(row.window_start).getTime();
    if (now.getTime() - previousWindowStart <= LOGIN_FAILURE_WINDOW_MS) {
      failedCount = Number(row.failed_count) + 1;
      windowStart = previousWindowStart;
    }
  }
  const lockMs = lockDurationMsForFailureCount(failedCount);
  const lockedUntil = lockMs > 0 ? new Date(now.getTime() + lockMs).toISOString() : null;
  await client.execute({
    sql: `INSERT INTO login_limits (scope_key, failed_count, window_start, locked_until)
          VALUES (?, ?, ?, ?)
          ON CONFLICT(scope_key) DO UPDATE SET
            failed_count = excluded.failed_count,
            window_start = excluded.window_start,
            locked_until = excluded.locked_until`,
    args: [scopeKey, failedCount, new Date(windowStart).toISOString(), lockedUntil],
  });
  return {
    locked: lockMs > 0,
    retryAfterSeconds: lockMs > 0 ? Math.ceil(lockMs / 1000) : 0,
    lockedUntil,
  };
}

export async function clearLoginLimit(client: Client, scopeKey: string): Promise<void> {
  await client.execute({ sql: 'DELETE FROM login_limits WHERE scope_key = ?', args: [scopeKey] });
}
