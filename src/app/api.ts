import type { GameState, WorldDefinition } from '../domain/types';

export interface AccountUser {
  id: string;
  username: string;
  mustChangePassword: boolean;
}

export interface SaveMeta {
  revision: number;
  lastSavedAt: string | null;
  schemaVersion: number;
  sha256: string | null;
  sizeBytes: number | null;
}

export interface GameLoadResponse {
  world: WorldDefinition;
  save: SaveMeta;
  snapshot: GameState;
  autoSaveIntervalSeconds?: number;
}

export interface SaveResponse {
  save: SaveMeta;
  idempotent: boolean;
}

export interface VersionConflictDetails {
  currentRevision: number;
  lastSavedAt: string | null;
  worldId: string;
  layoutHash: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;
  readonly retryAfterSeconds?: number;

  constructor(
    status: number,
    code: string,
    message: string,
    options?: { details?: Record<string, unknown>; retryAfterSeconds?: number },
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = options?.details;
    this.retryAfterSeconds = options?.retryAfterSeconds;
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT';
  body?: unknown;
  skipAuthEvent?: boolean;
  keepalive?: boolean;
}

function emitUnauthorized(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('nf:unauthorized'));
  }
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: options.method ?? 'GET',
      credentials: 'include',
      cache: 'no-store',
      keepalive: options.keepalive ?? false,
      headers: options.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', '网络连接失败，请检查网络后重试');
  }

  let payload: unknown = null;
  const text = await response.text();
  if (text) {
    try {
      payload = JSON.parse(text) as unknown;
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const errorRecord =
      payload && typeof payload === 'object'
        ? (payload as { error?: { code?: unknown; message?: unknown; details?: unknown } }).error
        : undefined;
    const code =
      errorRecord && typeof errorRecord.code === 'string' ? errorRecord.code : 'REQUEST_FAILED';
    const message =
      errorRecord && typeof errorRecord.message === 'string'
        ? errorRecord.message
        : '请求失败（' + response.status + '）';
    const details =
      errorRecord && errorRecord.details && typeof errorRecord.details === 'object'
        ? (errorRecord.details as Record<string, unknown>)
        : undefined;
    const retryAfterHeader = response.headers.get('retry-after');
    const retryAfterSeconds =
      retryAfterHeader && Number.isFinite(Number(retryAfterHeader))
        ? Number(retryAfterHeader)
        : details && typeof details.retryAfterSeconds === 'number'
          ? details.retryAfterSeconds
          : undefined;
    if (response.status === 401 && !options.skipAuthEvent) emitUnauthorized();
    throw new ApiError(response.status, code, message, { details, retryAfterSeconds });
  }

  return payload as T;
}

export function login(username: string, password: string): Promise<{ user: AccountUser; expiresAt: string }> {
  return request('/api/auth/login', {
    method: 'POST',
    body: { username, password },
    skipAuthEvent: true,
  });
}

export function fetchMe(): Promise<{ user: AccountUser; expiresAt: string }> {
  return request('/api/auth/me', { skipAuthEvent: true });
}

export function changePassword(
  currentPassword: string,
  newPassword: string,
): Promise<{ ok: true; reloginRequired: true }> {
  return request('/api/auth/change-password', {
    method: 'POST',
    body: { currentPassword, newPassword },
  });
}

export function logout(): Promise<{ ok: true }> {
  return request('/api/auth/logout', { method: 'POST', skipAuthEvent: true });
}

export function logoutAll(): Promise<{ ok: true }> {
  return request('/api/auth/logout-all', { method: 'POST', skipAuthEvent: true });
}

export function bootstrapGame(): Promise<GameLoadResponse> {
  return request('/api/game/bootstrap', { method: 'POST' });
}

export function getGameSave(): Promise<GameLoadResponse> {
  return request('/api/save');
}

export function putGameSave(
  payload: {
    worldId: string;
    layoutHash: string;
    baseRevision: number;
    requestId: string;
    snapshot: GameState;
  },
  options?: { keepalive?: boolean },
): Promise<SaveResponse> {
  return request('/api/save', {
    method: 'PUT',
    body: payload,
    keepalive: options?.keepalive,
  });
}
