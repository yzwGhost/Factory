import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Client } from '@libsql/client';
import type { Hono } from 'hono';
import { loadConfig, type AppConfig } from '../server/config';
import { createDatabase } from '../server/db/database';
import { createApp } from '../server/app';
import { LocalSnapshotStorage } from '../server/storage/snapshotStorage';
import { initializeAdmin, resetAdminPassword } from '../server/services/adminService';
import { hashPassword, verifyPassword, validateNewPassword } from '../server/auth/password';
import {
  addBuildingAt,
  addRecipeBuilding,
  addStorage,
  connect,
  zoneId,
} from './helpers';
import { simulateTicks } from '../src/simulation/engine';
import type { GameState, WorldDefinition } from '../src/domain/types';

const BASE = 'http://localhost:5173';
const ADMIN = 'ghost6666';
const INITIAL_PASSWORD = 'initial-password-for-tests';
const NEW_PASSWORD = 'N3w-Str0ng-Passw0rd!2026';

interface TestContext {
  dir: string;
  config: AppConfig;
  client: Client;
  storage: LocalSnapshotStorage;
  app: Hono;
  now: Date;
}

interface RequestOptions {
  method?: string;
  cookie?: string;
  json?: unknown;
  origin?: string | null;
  headers?: Record<string, string>;
}

interface ApiResult {
  status: number;
  body: any;
  cookie: string | null;
  headers: Headers;
}

const contexts: TestContext[] = [];

async function createContext(): Promise<TestContext> {
  const dir = mkdtempSync(join(tmpdir(), 'node-factory-server-'));
  const env = {
    NODE_ENV: 'test',
    TURSO_DATABASE_URL: 'file:' + join(dir, 'test.db').replace(/\\/g, '/'),
    APP_ORIGIN: BASE,
    COOKIE_SECURE: 'false',
  } as NodeJS.ProcessEnv;
  const baseConfig = loadConfig(env, dir);
  const storageRoot = join(dir, 'snapshots');
  const config: AppConfig = {
    ...baseConfig,
    storage: { kind: 'local', rootDir: storageRoot },
    appOrigins: [BASE],
    cookieSecure: false,
    autoSaveIntervalSeconds: 120,
  };
  const client = await createDatabase(config);
  const storage = new LocalSnapshotStorage(storageRoot);
  const now = new Date('2026-12-25T12:00:00.000Z');
  const app = createApp({
    config,
    client,
    storage,
    now: () => new Date(now.getTime()),
  });
  const ctx: TestContext = { dir, config, client, storage, app, now };
  contexts.push(ctx);
  return ctx;
}

async function initializeTestAdmin(ctx: TestContext, password = INITIAL_PASSWORD): Promise<void> {
  const result = await initializeAdmin(ctx.client, ADMIN, password, new Date(ctx.now.getTime()));
  expect(result.created).toBe(true);
}

async function markPasswordChanged(ctx: TestContext): Promise<void> {
  await ctx.client.execute({
    sql: 'UPDATE users SET must_change_password = 0 WHERE username = ?',
    args: [ADMIN],
  });
}

function extractSessionCookie(headers: Headers): string | null {
  const raw = headers.get('set-cookie');
  if (!raw) return null;
  const match = /nf_session=([^;]*)/.exec(raw);
  if (!match || !match[1]) return null;
  return 'nf_session=' + match[1];
}

async function api(ctx: TestContext, path: string, options: RequestOptions = {}): Promise<ApiResult> {
  const headers = new Headers(options.headers);
  if (options.cookie) headers.set('cookie', options.cookie);
  if (options.origin !== null) headers.set('origin', options.origin ?? BASE);
  let body: string | undefined;
  if (options.json !== undefined) {
    headers.set('content-type', 'application/json');
    body = JSON.stringify(options.json);
  }
  const method = options.method ?? (options.json !== undefined ? 'POST' : 'GET');
  const response = await ctx.app.request(BASE + path, { method, headers, body });
  const text = await response.text();
  let parsed: unknown = text;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    // keep raw text
  }
  return {
    status: response.status,
    body: parsed,
    cookie: extractSessionCookie(response.headers),
    headers: response.headers,
  };
}

async function login(ctx: TestContext, username: string, password: string): Promise<ApiResult> {
  return api(ctx, '/api/auth/login', { json: { username, password } });
}

async function readySession(ctx: TestContext, password = INITIAL_PASSWORD): Promise<string> {
  await markPasswordChanged(ctx);
  const response = await login(ctx, ADMIN, password);
  expect(response.status).toBe(200);
  expect(response.cookie).toBeTruthy();
  return response.cookie as string;
}

function buildSavedSnapshot(world: WorldDefinition, initial: GameState): GameState {
  let state = initial;
  const drill = addBuildingAt(world, state, 'mining_drill', { x: 0, y: 0 });
  state = connect(world, drill.state, zoneId('iron_ore'), 'out', drill.id, 'in').state;
  const smelter = addRecipeBuilding(world, state, 'smelter', 'iron_plate', { x: 300, y: 0 });
  state = smelter.state;
  const storage = addStorage(world, state, 'iron_plate', { x: 600, y: 0 });
  state = storage.state;
  const oreEdge = connect(world, state, drill.id, 'out', smelter.id, 'in:iron_ore');
  state = oreEdge.state;
  state = connect(world, state, smelter.id, 'out:iron_plate', storage.id, 'in').state;
  return simulateTicks(world, state, 24);
}

async function bootstrap(ctx: TestContext, cookie: string): Promise<ApiResult> {
  return api(ctx, '/api/game/bootstrap', { method: 'POST', cookie });
}

async function saveSnapshot(
  ctx: TestContext,
  cookie: string,
  input: {
    worldId: string;
    layoutHash: string;
    baseRevision: number;
    requestId: string;
    snapshot: unknown;
  },
): Promise<ApiResult> {
  return api(ctx, '/api/save', { method: 'PUT', cookie, json: input });
}

function queryCount(ctx: TestContext, sql: string): Promise<number> {
  return ctx.client.execute(sql).then((result) => Number((result.rows[0] as unknown as { count: number }).count));
}

beforeEach(() => {});

afterEach(async () => {
  while (contexts.length > 0) {
    const ctx = contexts.pop() as TestContext;
    try {
      ctx.client.close();
    } catch {
      // ignore
    }
    // Windows may keep the SQLite file handle briefly after closing the libSQL client.
    await new Promise((resolve) => setTimeout(resolve, 30));
    try {
      rmSync(ctx.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      // Temp directory cleanup is best-effort and must not mask test assertions.
    }
  }
});

describe('authentication and session security', () => {
  it('enforces CSRF origin, Argon2id password change, session revocation and re-login', async () => {
    const ctx = await createContext();
    await initializeTestAdmin(ctx);

    expect((await api(ctx, '/api/auth/me')).status).toBe(401);
    expect((await saveSnapshot(ctx, '', { worldId: 'x', layoutHash: '0'.repeat(64), baseRevision: 0, requestId: 'req-00001', snapshot: {} })).status).toBe(401);

    expect((await login(ctx, ADMIN, INITIAL_PASSWORD)).status).toBe(200);
    const loggedIn = await login(ctx, ADMIN, INITIAL_PASSWORD);
    expect(loggedIn.status).toBe(200);
    expect(loggedIn.body.user).toMatchObject({ username: ADMIN, mustChangePassword: true });
    expect(loggedIn.cookie).toMatch(/^nf_session=/);
    expect(loggedIn.headers.get('set-cookie')).toContain('HttpOnly');
    expect(loggedIn.headers.get('set-cookie')).toContain('SameSite=Lax');
    expect(loggedIn.headers.get('set-cookie')).toContain('Path=/');

    // CSRF: missing or foreign Origin is rejected for state-changing requests.
    const noOrigin = await api(ctx, '/api/auth/login', {
      method: 'POST',
      origin: null,
      json: { username: ADMIN, password: INITIAL_PASSWORD },
    });
    expect(noOrigin.status).toBe(403);
    expect(noOrigin.body.error.code).toBe('CSRF_ORIGIN_INVALID');
    const badOrigin = await api(ctx, '/api/auth/login', {
      method: 'POST',
      origin: 'https://evil.example',
      json: { username: ADMIN, password: INITIAL_PASSWORD },
    });
    expect(badOrigin.status).toBe(403);

    const wrong = await login(ctx, ADMIN, 'wrong-password');
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');

    // Initial password requires change before game endpoints.
    const preChangeBootstrap = await bootstrap(ctx, loggedIn.cookie as string);
    expect(preChangeBootstrap.status).toBe(403);
    expect(preChangeBootstrap.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');

    const badCurrent = await api(ctx, '/api/auth/change-password', {
      method: 'POST',
      cookie: loggedIn.cookie as string,
      json: { currentPassword: 'not-the-current', newPassword: NEW_PASSWORD },
    });
    expect(badCurrent.status).toBe(400);
    expect(badCurrent.body.error.code).toBe('CURRENT_PASSWORD_INCORRECT');

    const weak = await api(ctx, '/api/auth/change-password', {
      method: 'POST',
      cookie: loggedIn.cookie as string,
      json: { currentPassword: INITIAL_PASSWORD, newPassword: 'short' },
    });
    expect(weak.status).toBe(400);
    expect(weak.body.error.code).toBe('WEAK_PASSWORD');

    const changed = await api(ctx, '/api/auth/change-password', {
      method: 'POST',
      cookie: loggedIn.cookie as string,
      json: { currentPassword: INITIAL_PASSWORD, newPassword: NEW_PASSWORD },
    });
    expect(changed.status).toBe(200);
    expect(changed.body).toEqual({ ok: true, reloginRequired: true });
    expect(changed.headers.get('set-cookie')).toContain('Max-Age=0');

    // All old sessions are revoked immediately.
    expect((await api(ctx, '/api/auth/me', { cookie: loggedIn.cookie as string })).status).toBe(401);
    expect((await login(ctx, ADMIN, INITIAL_PASSWORD)).status).toBe(401);

    const relogin = await login(ctx, ADMIN, NEW_PASSWORD);
    expect(relogin.status).toBe(200);
    expect(relogin.body.user.mustChangePassword).toBe(false);
    expect(relogin.cookie).toBeTruthy();
    expect((await api(ctx, '/api/auth/me', { cookie: relogin.cookie as string })).status).toBe(200);
  });

  it('stores an Argon2id hash and enforces password policy', async () => {
    const hash = await hashPassword('example-password-123!');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(hash, 'example-password-123!')).toBe(true);
    expect(await verifyPassword(hash, 'wrong-password')).toBe(false);
    expect(validateNewPassword('short', 'ghost6666', 'old')).not.toBeNull();
    expect(validateNewPassword('ghost6666-new-pass!', 'ghost6666', 'old')).not.toBeNull();
    expect(validateNewPassword('password-123456', 'ghost6666', 'old')).not.toBeNull();
    expect(validateNewPassword('aaaaaaaaaaaa', 'ghost6666', 'old')).not.toBeNull();
    expect(validateNewPassword('alllowercasepassword', 'ghost6666', 'old')).not.toBeNull();
    expect(validateNewPassword(NEW_PASSWORD, 'ghost6666', 'old')).toBeNull();
    expect(validateNewPassword('another-password-456!', 'ghost6666', NEW_PASSWORD)).not.toBeNull();
  });

  it('rate-limits repeated login failures for an account/source pair in persistent storage', async () => {
    const ctx = await createContext();
    await initializeTestAdmin(ctx);
    for (let attempt = 0; attempt < 5; attempt++) {
      const response = await login(ctx, 'unknown-account', 'wrong-password');
      expect(response.status).toBe(401);
    }
    const locked = await login(ctx, 'unknown-account', 'wrong-password');
    expect(locked.status).toBe(429);
    expect(locked.body.error.code).toBe('RATE_LIMITED');
    expect(Number(locked.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(await queryCount(ctx, 'SELECT COUNT(*) AS count FROM login_limits')).toBe(1);

    // A different account/source pair still works.
    const other = await login(ctx, ADMIN, INITIAL_PASSWORD);
    expect(other.status).toBe(200);

    // Lock expires with time; the persistent counter continues into stronger cooldown.
    ctx.now.setTime(ctx.now.getTime() + 16_000);
    const afterUnlock = await login(ctx, 'unknown-account', 'wrong-password');
    expect(afterUnlock.status).toBe(401);
    const lockedAgain = await login(ctx, 'unknown-account', 'wrong-password');
    expect(lockedAgain.status).toBe(429);
    expect(Number(lockedAgain.headers.get('retry-after'))).toBeGreaterThanOrEqual(30);
  });

  it('revokes only the current session on logout and all sessions on logout-all', async () => {
    const ctx = await createContext();
    await initializeTestAdmin(ctx);
    await markPasswordChanged(ctx);
    const first = await login(ctx, ADMIN, INITIAL_PASSWORD);
    const second = await login(ctx, ADMIN, INITIAL_PASSWORD);
    expect(first.cookie && second.cookie).toBeTruthy();

    expect((await api(ctx, '/api/auth/me', { cookie: first.cookie as string })).status).toBe(200);
    expect((await api(ctx, '/api/auth/me', { cookie: second.cookie as string })).status).toBe(200);

    const logout = await api(ctx, '/api/auth/logout', { method: 'POST', cookie: first.cookie as string });
    expect(logout.status).toBe(200);
    expect((await api(ctx, '/api/auth/me', { cookie: first.cookie as string })).status).toBe(401);
    expect((await api(ctx, '/api/auth/me', { cookie: second.cookie as string })).status).toBe(200);

    const logoutAll = await api(ctx, '/api/auth/logout-all', { method: 'POST', cookie: second.cookie as string });
    expect(logoutAll.status).toBe(200);
    expect((await api(ctx, '/api/auth/me', { cookie: second.cookie as string })).status).toBe(401);
  });

  it('keeps admin initialization idempotent and supports maintainer password reset', async () => {
    const ctx = await createContext();
    await initializeTestAdmin(ctx, 'first-password');
    const secondInit = await initializeAdmin(ctx.client, ADMIN, 'different-password', new Date(ctx.now.getTime()));
    expect(secondInit.created).toBe(false);
    expect(await queryCount(ctx, 'SELECT COUNT(*) AS count FROM users')).toBe(1);
    expect((await login(ctx, ADMIN, 'first-password')).status).toBe(200);
    expect((await login(ctx, ADMIN, 'different-password')).status).toBe(401);

    const session = await login(ctx, ADMIN, 'first-password');
    const reset = await resetAdminPassword(ctx.client, ADMIN, 'reset-password-for-test', new Date(ctx.now.getTime()));
    expect(reset).toBe(true);
    expect((await api(ctx, '/api/auth/me', { cookie: session.cookie as string })).status).toBe(401);
    expect((await login(ctx, ADMIN, 'first-password')).status).toBe(401);
    const afterReset = await login(ctx, ADMIN, 'reset-password-for-test');
    expect(afterReset.status).toBe(200);
    expect(afterReset.body.user.mustChangePassword).toBe(true);
  });
});

describe('unique permanent world and cloud saves', () => {
  it('bootstraps one permanent 23-zone world idempotently, including concurrent first entry', async () => {
    const ctx = await createContext();
    await initializeTestAdmin(ctx);
    const cookie = await readySession(ctx);

    const [first, second] = await Promise.all([bootstrap(ctx, cookie), bootstrap(ctx, cookie)]);
    expect([first.status, second.status]).toEqual([200, 200]);
    expect(first.body.world.worldId).toBeTruthy();
    expect(first.body.world.worldId).toBe(second.body.world.worldId);
    expect(first.body.world.layoutHash).toBe(second.body.world.layoutHash);
    expect(first.body.world.resourceZoneNodes).toHaveLength(23);
    expect(first.body.world.generatorVersion).toBe('v2-grouped-belt');
    expect(first.body.save.revision).toBe(0);
    expect(first.body.save.lastSavedAt).toBeNull();
    expect(first.body.autoSaveIntervalSeconds).toBe(120);
    expect(first.body.snapshot).toMatchObject({
      schemaVersion: 2,
      worldId: first.body.world.worldId,
      layoutHash: first.body.world.layoutHash,
      gameTick: 0,
      playSpeed: 1,
      buildingNodes: {},
      connections: [],
    });
    expect(await queryCount(ctx, 'SELECT COUNT(*) AS count FROM worlds')).toBe(1);
    expect(await queryCount(ctx, 'SELECT COUNT(*) AS count FROM saves')).toBe(1);

    const third = await bootstrap(ctx, cookie);
    expect(third.status).toBe(200);
    expect(third.body.world.worldId).toBe(first.body.world.worldId);
    expect(third.body.world.seed).toBe(first.body.world.seed);
    expect(third.body.save.revision).toBe(0);

    const save = await api(ctx, '/api/save', { cookie });
    expect(save.status).toBe(200);
    expect(save.body.world.worldId).toBe(first.body.world.worldId);
    expect(save.body.snapshot.gameTick).toBe(0);
  });

  it('saves snapshots with idempotency, CAS conflict detection, world tamper rejection and reload', async () => {
    const ctx = await createContext();
    await initializeTestAdmin(ctx);
    const cookie = await readySession(ctx);
    const boot = await bootstrap(ctx, cookie);
    const world = boot.body.world as WorldDefinition;
    const snapshot = buildSavedSnapshot(world, boot.body.snapshot as GameState);
    expect(snapshot.gameTick).toBe(24);

    const save1 = await saveSnapshot(ctx, cookie, {
      worldId: world.worldId,
      layoutHash: world.layoutHash,
      baseRevision: 0,
      requestId: 'req-save-0001',
      snapshot,
    });
    expect(save1.status).toBe(200);
    expect(save1.body.idempotent).toBe(false);
    expect(save1.body.save.revision).toBe(1);
    expect(save1.body.save.lastSavedAt).toBeTruthy();
    expect(save1.body.save.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(save1.body.save.sizeBytes).toBeGreaterThan(0);
    expect(await queryCount(ctx, 'SELECT COUNT(*) AS count FROM save_revisions')).toBe(1);

    // Idempotent retry returns the same revision and does not create a duplicate row.
    const retry = await saveSnapshot(ctx, cookie, {
      worldId: world.worldId,
      layoutHash: world.layoutHash,
      baseRevision: 0,
      requestId: 'req-save-0001',
      snapshot,
    });
    expect(retry.status).toBe(200);
    expect(retry.body.idempotent).toBe(true);
    expect(retry.body.save.revision).toBe(1);
    expect(await queryCount(ctx, 'SELECT COUNT(*) AS count FROM save_revisions')).toBe(1);

    // Same requestId with different content is rejected.
    const snapshotNext = simulateTicks(world, snapshot, 1);
    const idemConflict = await saveSnapshot(ctx, cookie, {
      worldId: world.worldId,
      layoutHash: world.layoutHash,
      baseRevision: 0,
      requestId: 'req-save-0001',
      snapshot: snapshotNext,
    });
    expect(idemConflict.status).toBe(409);
    expect(idemConflict.body.error.code).toBe('IDEMPOTENCY_CONFLICT');

    // Reload from cloud matches the saved snapshot.
    const reloaded = await bootstrap(ctx, cookie);
    expect(reloaded.status).toBe(200);
    expect(reloaded.body.save.revision).toBe(1);
    expect(reloaded.body.snapshot).toEqual(snapshot);

    // Second save advances revision; old-base save conflicts with current metadata.
    const save2 = await saveSnapshot(ctx, cookie, {
      worldId: world.worldId,
      layoutHash: world.layoutHash,
      baseRevision: 1,
      requestId: 'req-save-0002',
      snapshot: snapshotNext,
    });
    expect(save2.status).toBe(200);
    expect(save2.body.save.revision).toBe(2);

    const stale = await saveSnapshot(ctx, cookie, {
      worldId: world.worldId,
      layoutHash: world.layoutHash,
      baseRevision: 1,
      requestId: 'req-save-0003',
      snapshot: simulateTicks(world, snapshotNext, 1),
    });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');
    expect(stale.body.error.details.currentRevision).toBe(2);
    expect(stale.body.error.details.lastSavedAt).toBeTruthy();
    expect(stale.body.error.details.worldId).toBe(world.worldId);

    // Reusing the same request with the latest base succeeds through normal CAS.
    const retryWithLatest = await saveSnapshot(ctx, cookie, {
      worldId: world.worldId,
      layoutHash: world.layoutHash,
      baseRevision: 2,
      requestId: 'req-save-0003',
      snapshot: simulateTicks(world, snapshotNext, 1),
    });
    expect(retryWithLatest.status).toBe(200);
    expect(retryWithLatest.body.save.revision).toBe(3);

    // World/layout tampering and invalid snapshot contents are rejected without changing the save.
    const wrongWorld = await saveSnapshot(ctx, cookie, {
      worldId: 'other-world-id',
      layoutHash: world.layoutHash,
      baseRevision: 3,
      requestId: 'req-bad-world-1',
      snapshot: snapshotNext,
    });
    expect(wrongWorld.status).toBe(422);
    expect(wrongWorld.body.error.code).toBe('WORLD_MISMATCH');
    const wrongHash = await saveSnapshot(ctx, cookie, {
      worldId: world.worldId,
      layoutHash: '0'.repeat(64),
      baseRevision: 3,
      requestId: 'req-bad-hash-1',
      snapshot: snapshotNext,
    });
    expect(wrongHash.status).toBe(422);
    const badSnapshot: any = JSON.parse(JSON.stringify(snapshotNext));
    badSnapshot.buildingNodes[Object.keys(badSnapshot.buildingNodes)[0]].position = { x: 5, y: 0 };
    const invalid = await saveSnapshot(ctx, cookie, {
      worldId: world.worldId,
      layoutHash: world.layoutHash,
      baseRevision: 3,
      requestId: 'req-bad-snap-1',
      snapshot: badSnapshot,
    });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('INVALID_SNAPSHOT');
    const current = await api(ctx, '/api/save', { cookie });
    expect(current.body.save.revision).toBe(3);
    expect(await queryCount(ctx, 'SELECT COUNT(*) AS count FROM save_revisions')).toBe(3);

    // Unauthenticated save is rejected.
    const unauth = await saveSnapshot(ctx, '', {
      worldId: world.worldId,
      layoutHash: world.layoutHash,
      baseRevision: 0,
      requestId: 'req-unauth-01',
      snapshot,
    });
    expect(unauth.status).toBe(401);
  });

  it('keeps only the latest five revisions and never deletes the current object', async () => {
    const ctx = await createContext();
    await initializeTestAdmin(ctx);
    const cookie = await readySession(ctx);
    const boot = await bootstrap(ctx, cookie);
    const world = boot.body.world as WorldDefinition;
    let snapshot = buildSavedSnapshot(world, boot.body.snapshot as GameState);
    let revision = 0;
    const keys: string[] = [];
    for (let index = 1; index <= 7; index++) {
      snapshot = simulateTicks(world, snapshot, 1);
      const response = await saveSnapshot(ctx, cookie, {
        worldId: world.worldId,
        layoutHash: world.layoutHash,
        baseRevision: revision,
        requestId: 'req-retention-' + String(index).padStart(2, '0'),
        snapshot,
      });
      expect(response.status).toBe(200);
      revision = response.body.save.revision;
      const row = await ctx.client.execute({
        sql: 'SELECT snapshot_key FROM saves WHERE world_id = ?',
        args: [world.worldId],
      });
      keys.push(String((row.rows[0] as unknown as { snapshot_key: string }).snapshot_key));
    }
    expect(revision).toBe(7);
    expect(await queryCount(ctx, 'SELECT COUNT(*) AS count FROM save_revisions')).toBe(5);
    // Current and the four newest previous objects remain readable; the two oldest are gone.
    for (let index = 2; index < keys.length; index++) {
      const data = await ctx.storage.get(keys[index]);
      expect(data.length).toBeGreaterThan(0);
    }
    await expect(ctx.storage.get(keys[0])).rejects.toThrow();
    await expect(ctx.storage.get(keys[1])).rejects.toThrow();
    const reloaded = await bootstrap(ctx, cookie);
    expect(reloaded.status).toBe(200);
    expect(reloaded.body.save.revision).toBe(7);
    expect(reloaded.body.snapshot).toEqual(snapshot);
  });

  it('allows at most one concurrent save at the same base revision', async () => {
    const ctx = await createContext();
    await initializeTestAdmin(ctx);
    const cookie = await readySession(ctx);
    const boot = await bootstrap(ctx, cookie);
    const world = boot.body.world as WorldDefinition;
    const snapshot = buildSavedSnapshot(world, boot.body.snapshot as GameState);
    const first = await saveSnapshot(ctx, cookie, {
      worldId: world.worldId,
      layoutHash: world.layoutHash,
      baseRevision: 0,
      requestId: 'req-base-save-01',
      snapshot,
    });
    expect(first.status).toBe(200);

    const nextA = simulateTicks(world, snapshot, 1);
    const nextB = simulateTicks(world, snapshot, 2);
    const [a, b] = await Promise.all([
      saveSnapshot(ctx, cookie, {
        worldId: world.worldId,
        layoutHash: world.layoutHash,
        baseRevision: 1,
        requestId: 'req-race-save-01',
        snapshot: nextA,
      }),
      saveSnapshot(ctx, cookie, {
        worldId: world.worldId,
        layoutHash: world.layoutHash,
        baseRevision: 1,
        requestId: 'req-race-save-02',
        snapshot: nextB,
      }),
    ]);
    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual([200, 409]);
    const conflict = a.status === 409 ? a : b;
    expect(conflict.body.error.code).toBe('VERSION_CONFLICT');
    const current = await api(ctx, '/api/save', { cookie });
    expect(current.body.save.revision).toBe(2);
    expect(await queryCount(ctx, 'SELECT COUNT(*) AS count FROM save_revisions')).toBe(2);
  });

  it('reports snapshot load failures without creating a new world or clearing progress', async () => {
    const ctx = await createContext();
    await initializeTestAdmin(ctx);
    const cookie = await readySession(ctx);
    const boot = await bootstrap(ctx, cookie);
    const world = boot.body.world as WorldDefinition;
    const snapshot = buildSavedSnapshot(world, boot.body.snapshot as GameState);
    const save = await saveSnapshot(ctx, cookie, {
      worldId: world.worldId,
      layoutHash: world.layoutHash,
      baseRevision: 0,
      requestId: 'req-load-fail-01',
      snapshot,
    });
    expect(save.status).toBe(200);
    const saveRow = await ctx.client.execute({
      sql: 'SELECT snapshot_key FROM saves WHERE world_id = ?',
      args: [world.worldId],
    });
    const key = String((saveRow.rows[0] as unknown as { snapshot_key: string }).snapshot_key);
    const compressed = await ctx.storage.get(key);
    await ctx.storage.delete(key);

    const broken = await bootstrap(ctx, cookie);
    expect(broken.status).toBe(502);
    expect(broken.body.error.code).toBe('SNAPSHOT_LOAD_FAILED');
    expect(await queryCount(ctx, 'SELECT COUNT(*) AS count FROM worlds')).toBe(1);
    const dbState = await ctx.client.execute({
      sql: 'SELECT revision FROM saves WHERE world_id = ?',
      args: [world.worldId],
    });
    expect(Number((dbState.rows[0] as unknown as { revision: number }).revision)).toBe(1);

    // A corrupt object with wrong bytes/hash is also rejected.
    await ctx.storage.put(key, Buffer.from('not-a-valid-snapshot'));
    const corrupt = await bootstrap(ctx, cookie);
    expect(corrupt.status).toBe(502);
    expect(corrupt.body.error.code).toBe('SNAPSHOT_LOAD_FAILED');

    // Restoring the valid object allows loading the same world and progress again.
    await ctx.storage.put(key, compressed);
    const recovered = await bootstrap(ctx, cookie);
    expect(recovered.status).toBe(200);
    expect(recovered.body.world.worldId).toBe(world.worldId);
    expect(recovered.body.save.revision).toBe(1);
    expect(recovered.body.snapshot).toEqual(snapshot);
  });

  it('rejects unauthenticated game and save endpoints', async () => {
    const ctx = await createContext();
    await initializeTestAdmin(ctx);
    expect((await bootstrap(ctx, '')).status).toBe(401);
    expect((await api(ctx, '/api/save')).status).toBe(401);
    expect((await api(ctx, '/api/auth/logout-all', { method: 'POST' })).status).toBe(401);
    expect((await api(ctx, '/api/unknown')).status).toBe(404);
  });
});
