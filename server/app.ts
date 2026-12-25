import { Hono } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { getCookie, setCookie } from 'hono/cookie';
import { getConnInfo } from '@hono/node-server/conninfo';
import { serveStatic } from '@hono/node-server/serve-static';
import { createHash } from 'node:crypto';
import type { Client } from '@libsql/client';
import type { AppConfig } from './config';
import type { SnapshotStorage } from './storage/snapshotStorage';
import {
  clearLoginLimit,
  checkLoginLimit,
  recordLoginFailure,
} from './auth/loginLimits';
import {
  getDummyPasswordHash,
  hashPassword,
  validateNewPassword,
  verifyPassword,
} from './auth/password';
import {
  SESSION_COOKIE_NAME,
  createSession,
  resolveSession,
  revokeAllSessions,
  revokeSessionByToken,
  type AuthSession,
} from './auth/session';
import { findUserById, findUserByUsername } from './auth/users';
import {
  GameServiceError,
  bootstrapGame,
  getGameSave,
  saveGame,
  type GameServiceDeps,
} from './services/gameService';
import { isRecord } from '../src/domain/validationUtils';

export interface AppDeps {
  config: AppConfig;
  client: Client;
  storage: SnapshotStorage;
  staticDir?: string;
  now?: () => Date;
}

class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;
  readonly headers?: Record<string, string>;

  constructor(
    status: number,
    code: string,
    message: string,
    options?: { details?: Record<string, unknown>; headers?: Record<string, string> },
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = options?.details;
    this.headers = options?.headers;
  }
}

function errorJson(
  c: { json: (body: unknown, status: ContentfulStatusCode) => Response },
  status: number,
  code: string,
  message: string,
  details?: Record<string, unknown>,
): Response {
  const payload: { error: { code: string; message: string; details?: Record<string, unknown> } } = {
    error: { code, message },
  };
  if (details) payload.error.details = details;
  return c.json(payload, status as ContentfulStatusCode);
}

function getNow(deps: AppDeps): Date {
  return deps.now ? deps.now() : new Date();
}

function setSessionCookie(
  c: Parameters<Parameters<Hono['use']>[1]>[0],
  config: AppConfig,
  token: string,
  expiresAt: string,
  now: Date,
): void {
  const seconds = Math.max(1, Math.floor((new Date(expiresAt).getTime() - now.getTime()) / 1000));
  setCookie(c, SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: 'Lax',
    path: '/',
    maxAge: seconds,
  });
}

function clearSessionCookie(
  c: Parameters<Parameters<Hono['use']>[1]>[0],
  config: AppConfig,
): void {
  setCookie(c, SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: 'Lax',
    path: '/',
    maxAge: 0,
  });
}

function getClientIp(c: Parameters<Parameters<Hono['use']>[1]>[0], trustProxy: boolean): string {
  if (trustProxy) {
    const forwarded = c.req.header('x-forwarded-for');
    if (forwarded) {
      const first = forwarded.split(',')[0]?.trim();
      if (first) return first;
    }
  }
  try {
    const info = getConnInfo(c) as { remote?: { address?: string } };
    return info.remote?.address || 'unknown';
  } catch {
    return 'unknown';
  }
}

function loginScopeKey(username: string, ip: string): string {
  return createHash('sha256')
    .update(username.toLowerCase() + '|' + ip)
    .digest('hex');
}

async function readJsonBody(
  c: Parameters<Parameters<Hono['use']>[1]>[0],
  maxBytes: number,
): Promise<unknown> {
  const contentLengthHeader = c.req.header('content-length');
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new ApiError(413, 'PAYLOAD_TOO_LARGE', '请求体超过大小上限');
    }
  }
  let text: string;
  try {
    text = await c.req.text();
  } catch {
    throw new ApiError(400, 'INVALID_REQUEST', '无法读取请求体');
  }
  if (Buffer.byteLength(text, 'utf8') > maxBytes) {
    throw new ApiError(413, 'PAYLOAD_TOO_LARGE', '请求体超过大小上限');
  }
  if (!text.trim()) {
    throw new ApiError(400, 'INVALID_JSON', '请求体不能为空');
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ApiError(400, 'INVALID_JSON', '请求体必须是合法 JSON');
  }
}

type AuthLookup =
  | { ok: true; session: AuthSession; token: string }
  | { ok: false; response: Response };

async function requireSession(
  c: Parameters<Parameters<Hono['use']>[1]>[0],
  deps: AppDeps,
): Promise<AuthLookup> {
  const token = getCookie(c, SESSION_COOKIE_NAME);
  if (!token) {
    return {
      ok: false,
      response: errorJson(c, 401, 'UNAUTHENTICATED', '请先登录'),
    };
  }
  const session = await resolveSession(deps.client, token, getNow(deps));
  if (!session) {
    clearSessionCookie(c, deps.config);
    return {
      ok: false,
      response: errorJson(c, 401, 'UNAUTHENTICATED', '登录状态已过期，请重新登录'),
    };
  }
  return { ok: true, session, token };
}

function gameAccessError(
  c: Parameters<Parameters<Hono['use']>[1]>[0],
  session: AuthSession,
): Response | null {
  if (session.mustChangePassword) {
    return errorJson(c, 403, 'PASSWORD_CHANGE_REQUIRED', '首次登录需先修改初始密码');
  }
  return null;
}

export function createApp(deps: AppDeps): Hono {
  const app = new Hono();
  const gameDeps: GameServiceDeps = {
    client: deps.client,
    storage: deps.storage,
    config: deps.config,
    now: deps.now,
  };
  const requestOrigin = (c: Parameters<Parameters<Hono['use']>[1]>[0]): string => {
    try {
      return new URL(c.req.url).origin;
    } catch {
      return '';
    }
  };

  // Baseline security headers. No permissive CORS headers are emitted: V1 is same-origin.
  app.use('*', async (c, next) => {
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('X-Frame-Options', 'DENY');
    c.header('Referrer-Policy', 'same-origin');
    c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (deps.config.isProduction) {
      c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    await next();
  });

  // CSRF: all state-changing API requests must come from the configured site origin.
  app.use('/api/*', async (c, next) => {
    const method = c.req.method.toUpperCase();
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
      await next();
      return;
    }
    const origin = c.req.header('origin');
    const currentOrigin = requestOrigin(c);
    const allowed =
      !!origin &&
      (origin === currentOrigin || deps.config.appOrigins.includes(origin));
    if (!allowed) {
      return errorJson(c, 403, 'CSRF_ORIGIN_INVALID', '请求来源校验失败，请从站点页面操作');
    }
    await next();
  });

  app.post('/api/auth/login', async (c) => {
    const rawBody = await readJsonBody(c, 4096);
    if (
      !isRecord(rawBody) ||
      typeof rawBody.username !== 'string' ||
      typeof rawBody.password !== 'string'
    ) {
      throw new ApiError(400, 'INVALID_REQUEST', '请输入账号和密码');
    }
    const username = rawBody.username.trim();
    const password = rawBody.password;
    if (!username || username.length > 64 || !password || password.length > 256) {
      throw new ApiError(400, 'INVALID_REQUEST', '请输入账号和密码');
    }

    const now = getNow(deps);
    const ip = getClientIp(c, deps.config.trustProxy);
    const scopeKey = loginScopeKey(username, ip);
    const limitState = await checkLoginLimit(deps.client, scopeKey, now);
    if (limitState.locked) {
      c.header('Retry-After', String(limitState.retryAfterSeconds));
      return errorJson(
        c,
        429,
        'RATE_LIMITED',
        '登录尝试过于频繁，请在 ' + limitState.retryAfterSeconds + ' 秒后重试',
        { retryAfterSeconds: limitState.retryAfterSeconds },
      );
    }

    const user = await findUserByUsername(deps.client, username);
    let valid = false;
    if (user) {
      valid = await verifyPassword(user.passwordHash, password);
    } else {
      // Equalize costly password verification for unknown users.
      await verifyPassword(await getDummyPasswordHash(), password);
    }
    if (!user || !valid) {
      const failure = await recordLoginFailure(deps.client, scopeKey, now);
      if (failure.locked) {
        c.header('Retry-After', String(failure.retryAfterSeconds));
      }
      return errorJson(c, 401, 'INVALID_CREDENTIALS', '账号或密码错误');
    }

    await clearLoginLimit(deps.client, scopeKey);
    const session = await createSession(deps.client, user.id, deps.config.sessionTtlDays, now);
    setSessionCookie(c, deps.config, session.token, session.expiresAt, now);
    return c.json({
      user: {
        id: user.id,
        username: user.username,
        mustChangePassword: user.mustChangePassword,
      },
      expiresAt: session.expiresAt,
    });
  });

  app.get('/api/auth/me', async (c) => {
    const auth = await requireSession(c, deps);
    if (!auth.ok) return auth.response;
    return c.json({
      user: {
        id: auth.session.userId,
        username: auth.session.username,
        mustChangePassword: auth.session.mustChangePassword,
      },
      expiresAt: auth.session.expiresAt,
    });
  });

  app.post('/api/auth/change-password', async (c) => {
    const auth = await requireSession(c, deps);
    if (!auth.ok) return auth.response;
    const rawBody = await readJsonBody(c, 4096);
    if (
      !isRecord(rawBody) ||
      typeof rawBody.currentPassword !== 'string' ||
      typeof rawBody.newPassword !== 'string'
    ) {
      throw new ApiError(400, 'INVALID_REQUEST', '请填写当前密码和新密码');
    }
    const currentPassword = rawBody.currentPassword;
    const newPassword = rawBody.newPassword;
    if (currentPassword.length === 0 || currentPassword.length > 256 || newPassword.length === 0) {
      throw new ApiError(400, 'INVALID_REQUEST', '请填写当前密码和新密码');
    }
    const user = await findUserById(deps.client, auth.session.userId);
    if (!user) {
      clearSessionCookie(c, deps.config);
      return errorJson(c, 401, 'UNAUTHENTICATED', '登录状态已过期，请重新登录');
    }
    const currentValid = await verifyPassword(user.passwordHash, currentPassword);
    if (!currentValid) {
      return errorJson(c, 400, 'CURRENT_PASSWORD_INCORRECT', '当前密码不正确');
    }
    const policyError = validateNewPassword(newPassword, user.username, currentPassword);
    if (policyError) {
      return errorJson(c, 400, 'WEAK_PASSWORD', policyError);
    }
    const newHash = await hashPassword(newPassword);
    const now = getNow(deps);
    await deps.client.batch(
      [
        {
          sql: 'UPDATE users SET password_hash = ?, must_change_password = 0, updated_at = ? WHERE id = ?',
          args: [newHash, now.toISOString(), user.id],
        },
        {
          sql: 'UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL',
          args: [now.toISOString(), user.id],
        },
      ],
      'write',
    );
    clearSessionCookie(c, deps.config);
    return c.json({ ok: true, reloginRequired: true });
  });

  app.post('/api/auth/logout', async (c) => {
    const token = getCookie(c, SESSION_COOKIE_NAME);
    if (token) {
      try {
        await revokeSessionByToken(deps.client, token, getNow(deps));
      } catch {
        // Logout should still clear the cookie and stop exposing the session in this browser.
      }
    }
    clearSessionCookie(c, deps.config);
    return c.json({ ok: true });
  });

  app.post('/api/auth/logout-all', async (c) => {
    const auth = await requireSession(c, deps);
    if (!auth.ok) return auth.response;
    await revokeAllSessions(deps.client, auth.session.userId, getNow(deps));
    clearSessionCookie(c, deps.config);
    return c.json({ ok: true });
  });

  app.post('/api/game/bootstrap', async (c) => {
    const auth = await requireSession(c, deps);
    if (!auth.ok) return auth.response;
    const accessError = gameAccessError(c, auth.session);
    if (accessError) return accessError;
    const result = await bootstrapGame(gameDeps, auth.session.userId);
    return c.json({ ...result, autoSaveIntervalSeconds: deps.config.autoSaveIntervalSeconds });
  });

  app.get('/api/save', async (c) => {
    const auth = await requireSession(c, deps);
    if (!auth.ok) return auth.response;
    const accessError = gameAccessError(c, auth.session);
    if (accessError) return accessError;
    const result = await getGameSave(gameDeps, auth.session.userId);
    return c.json({ ...result, autoSaveIntervalSeconds: deps.config.autoSaveIntervalSeconds });
  });

  app.put('/api/save', async (c) => {
    const auth = await requireSession(c, deps);
    if (!auth.ok) return auth.response;
    const accessError = gameAccessError(c, auth.session);
    if (accessError) return accessError;
    const rawBody = await readJsonBody(c, deps.config.maxSaveRequestBytes);
    const result = await saveGame(gameDeps, auth.session.userId, rawBody);
    return c.json(result);
  });

  app.all('/api/*', (c) => errorJson(c, 404, 'NOT_FOUND', '接口不存在'));

  if (deps.staticDir) {
    app.use('*', serveStatic({ root: deps.staticDir }));
    const serveIndex = serveStatic({ root: deps.staticDir, path: 'index.html' });
    app.get('*', async (c, next) => {
      if (c.req.path.startsWith('/assets/') || /\.[A-Za-z0-9]+$/.test(c.req.path)) {
        await next();
        return;
      }
      return serveIndex(c, next);
    });
  }

  app.onError((error, c) => {
    if (error instanceof GameServiceError) {
      return errorJson(c, error.status, error.code, error.message, error.details);
    }
    if (error instanceof ApiError) {
      if (error.headers) {
        for (const [key, value] of Object.entries(error.headers)) c.header(key, value);
      }
      return errorJson(c, error.status, error.code, error.message, error.details);
    }
    // Never expose stack traces, secrets, cookies or full snapshots in logs/responses.
    console.error('[api] unhandled error:', error instanceof Error ? error.message : 'unknown error');
    return errorJson(c, 500, 'INTERNAL_ERROR', '服务暂时不可用，请稍后重试');
  });

  return app;
}
