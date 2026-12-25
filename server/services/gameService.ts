import type { Client } from '@libsql/client';
import { createHash, randomUUID } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { AppConfig } from '../config';
import type { SnapshotStorage } from '../storage/snapshotStorage';
import { generateWorldDefinition } from '../../src/domain/world';
import { createInitialGameState } from '../../src/domain/state';
import {
  validateAuthoritativeWorld,
  validateGameStateSnapshot,
} from '../../src/domain/validation';
import { isRecord } from '../../src/domain/validationUtils';
import type { GameState, WorldDefinition } from '../../src/domain/types';

type Tx = Awaited<ReturnType<Client['transaction']>>;

export interface GameServiceDeps {
  client: Client;
  storage: SnapshotStorage;
  config: Pick<
    AppConfig,
    | 'keepRevisions'
    | 'maxSaveRequestBytes'
    | 'maxSnapshotUncompressedBytes'
    | 'maxSnapshotCompressedBytes'
  >;
  now?: () => Date;
}

export interface SaveMeta {
  revision: number;
  lastSavedAt: string | null;
  schemaVersion: number;
  sha256: string | null;
  sizeBytes: number | null;
}

export interface GameLoadResult {
  world: WorldDefinition;
  save: SaveMeta;
  snapshot: GameState;
}

export interface SaveGameResult {
  save: SaveMeta;
  idempotent: boolean;
}

export class GameServiceError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'GameServiceError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

interface WorldRow {
  id: string;
  user_id: string;
  seed: string;
  generator_version: string;
  resource_layout_json: string;
  layout_hash: string;
  created_at: string;
}

interface SaveRow {
  id: string;
  world_id: string;
  revision: number;
  snapshot_key: string | null;
  sha256: string | null;
  size_bytes: number | null;
  schema_version: number;
  last_saved_at: string | null;
}

interface RevisionRow {
  id: string;
  save_id: string;
  world_id?: string;
  revision: number;
  request_id: string;
  request_hash: string;
  object_key: string;
  sha256: string;
  size_bytes: number;
  created_at: string;
}

const WORLD_COLUMNS =
  'id, user_id, seed, generator_version, resource_layout_json, layout_hash, created_at';
const SAVE_COLUMNS =
  'id, world_id, revision, snapshot_key, sha256, size_bytes, schema_version, last_saved_at';
function sha256Hex(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map((entry) => canonicalJson(entry)).join(',') + ']';
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return (
    '{' +
    keys
      .filter((key) => record[key] !== undefined)
      .map((key) => JSON.stringify(key) + ':' + canonicalJson(record[key]))
      .join(',') +
    '}'
  );
}

function sha256FromRow(row: RevisionRow) {
  return {
    revision: Number(row.revision),
    lastSavedAt: row.created_at,
    schemaVersion: 1,
    sha256: row.sha256,
    sizeBytes: Number(row.size_bytes),
  };
}

function saveRowToMeta(row: SaveRow): SaveMeta {
  return {
    revision: Number(row.revision),
    lastSavedAt: row.last_saved_at,
    schemaVersion: Number(row.schema_version),
    sha256: row.sha256,
    sizeBytes: row.size_bytes === null ? null : Number(row.size_bytes),
  };
}

function parseWorldRow(row: WorldRow): WorldDefinition {
  let zones: unknown;
  try {
    zones = JSON.parse(row.resource_layout_json);
  } catch {
    throw new GameServiceError(502, 'WORLD_CORRUPT', '地图定义损坏，无法加载基地；请联系维护者');
  }
  if (!Array.isArray(zones)) {
    throw new GameServiceError(502, 'WORLD_CORRUPT', '地图定义损坏，无法加载基地；请联系维护者');
  }
  const world = {
    worldId: row.id,
    userId: row.user_id,
    generatorVersion: row.generator_version,
    seed: row.seed,
    resourceZoneNodes: zones,
    layoutHash: row.layout_hash,
    createdAt: row.created_at,
  } as WorldDefinition;
  const issue = validateAuthoritativeWorld(world);
  if (issue) {
    throw new GameServiceError(502, 'WORLD_CORRUPT', '地图定义校验失败，无法加载基地；请联系维护者');
  }
  return world;
}

async function selectWorldRowByUser(client: Client, userId: string): Promise<WorldRow | null> {
  const result = await client.execute({
    sql: 'SELECT ' + WORLD_COLUMNS + ' FROM worlds WHERE user_id = ? LIMIT 1',
    args: [userId],
  });
  return result.rows.length > 0 ? (result.rows[0] as unknown as WorldRow) : null;
}

async function selectSaveRowByWorld(client: Client, worldId: string): Promise<SaveRow | null> {
  const result = await client.execute({
    sql: 'SELECT ' + SAVE_COLUMNS + ' FROM saves WHERE world_id = ? LIMIT 1',
    args: [worldId],
  });
  return result.rows.length > 0 ? (result.rows[0] as unknown as SaveRow) : null;
}

async function loadWorldAndSave(
  client: Client,
  userId: string,
): Promise<{ world: WorldDefinition; saveRow: SaveRow } | null> {
  const worldRow = await selectWorldRowByUser(client, userId);
  if (!worldRow) return null;
  const world = parseWorldRow(worldRow);
  const saveRow = await selectSaveRowByWorld(client, world.worldId);
  if (!saveRow) {
    throw new GameServiceError(
      502,
      'SAVE_INDEX_MISSING',
      '云存档索引缺失，无法加载存档；不会创建新地图或清空原进度',
    );
  }
  return { world, saveRow };
}

async function loadSnapshotForSave(
  deps: GameServiceDeps,
  world: WorldDefinition,
  saveRow: SaveRow,
): Promise<GameState> {
  const revision = Number(saveRow.revision);
  if (revision === 0) {
    if (saveRow.snapshot_key) {
      throw new GameServiceError(502, 'SAVE_INDEX_INVALID', '云存档索引异常；不会创建新地图或清空原进度');
    }
    return createInitialGameState(world);
  }
  if (!saveRow.snapshot_key || !saveRow.sha256 || saveRow.size_bytes === null) {
    throw new GameServiceError(502, 'SAVE_INDEX_INVALID', '云存档索引异常；不会创建新地图或清空原进度');
  }
  let compressed: Buffer;
  try {
    compressed = await deps.storage.get(saveRow.snapshot_key);
  } catch {
    throw new GameServiceError(
      502,
      'SNAPSHOT_LOAD_FAILED',
      '云存档快照读取失败，请重试；原地图与进度不会被替换',
    );
  }
  if (compressed.length !== Number(saveRow.size_bytes) || sha256Hex(compressed) !== saveRow.sha256) {
    throw new GameServiceError(
      502,
      'SNAPSHOT_LOAD_FAILED',
      '云存档快照校验失败，请重试；原地图与进度不会被替换',
    );
  }
  let uncompressed: Buffer;
  try {
    uncompressed = gunzipSync(compressed, {
      maxOutputLength: deps.config.maxSnapshotUncompressedBytes + 1,
    });
  } catch {
    throw new GameServiceError(
      502,
      'SNAPSHOT_LOAD_FAILED',
      '云存档快照解压失败，请重试；原地图与进度不会被替换',
    );
  }
  if (uncompressed.length > deps.config.maxSnapshotUncompressedBytes) {
    throw new GameServiceError(502, 'SNAPSHOT_LOAD_FAILED', '云存档快照超过大小上限，无法加载');
  }
  let raw: unknown;
  try {
    raw = JSON.parse(uncompressed.toString('utf8'));
  } catch {
    throw new GameServiceError(
      502,
      'SNAPSHOT_LOAD_FAILED',
      '云存档快照内容损坏，请重试；原地图与进度不会被替换',
    );
  }
  const validation = validateGameStateSnapshot(raw, world);
  if (!validation.ok) {
    throw new GameServiceError(
      502,
      'SNAPSHOT_LOAD_FAILED',
      '云存档快照未通过规则校验，原地图与进度不会被替换',
    );
  }
  return validation.state;
}

/**
 * Idempotently returns or initializes the account's unique permanent world.
 * The world row and revision=0 save index are inserted atomically; concurrent first
 * requests converge on the single persisted row through UNIQUE(user_id) and INSERT OR IGNORE.
 */
export async function bootstrapGame(
  deps: GameServiceDeps,
  userId: string,
): Promise<GameLoadResult> {
  const existingWorld = await selectWorldRowByUser(deps.client, userId);
  let world: WorldDefinition;
  let saveRow: SaveRow;

  if (existingWorld) {
    world = parseWorldRow(existingWorld);
    const existingSave = await selectSaveRowByWorld(deps.client, world.worldId);
    if (!existingSave) {
      throw new GameServiceError(
        502,
        'SAVE_INDEX_MISSING',
        '云存档索引缺失，无法加载存档；不会创建新地图或清空原进度',
      );
    }
    saveRow = existingSave;
  } else {
    const definition = generateWorldDefinition({ userId, createdAt: (deps.now ?? (() => new Date()))().toISOString() });
    const layoutJson = JSON.stringify(definition.resourceZoneNodes);
    await deps.client.batch(
      [
        {
          sql: `INSERT OR IGNORE INTO worlds (id, user_id, seed, generator_version, resource_layout_json, layout_hash, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)`,
          args: [
            definition.worldId,
            userId,
            definition.seed,
            definition.generatorVersion,
            layoutJson,
            definition.layoutHash,
            definition.createdAt,
          ],
        },
        {
          sql: `INSERT OR IGNORE INTO saves (id, world_id, revision, schema_version)
                SELECT 'save_' || id, id, 0, 1 FROM worlds WHERE user_id = ?`,
          args: [userId],
        },
      ],
      'write',
    );
    const persistedWorld = await selectWorldRowByUser(deps.client, userId);
    if (!persistedWorld) {
      throw new GameServiceError(503, 'WORLD_INIT_FAILED', '基地初始化失败，请重试');
    }
    world = parseWorldRow(persistedWorld);
    const persistedSave = await selectSaveRowByWorld(deps.client, world.worldId);
    if (!persistedSave) {
      throw new GameServiceError(502, 'SAVE_INDEX_MISSING', '云存档索引缺失，无法加载存档');
    }
    saveRow = persistedSave;
  }

  const snapshot = await loadSnapshotForSave(deps, world, saveRow);
  return { world, save: saveRowToMeta(saveRow), snapshot };
}

export async function getGameSave(deps: GameServiceDeps, userId: string): Promise<GameLoadResult> {
  const loaded = await loadWorldAndSave(deps.client, userId);
  if (!loaded) {
    throw new GameServiceError(409, 'WORLD_NOT_INITIALIZED', '请先进入基地完成初始化');
  }
  const snapshot = await loadSnapshotForSave(deps, loaded.world, loaded.saveRow);
  return { world: loaded.world, save: saveRowToMeta(loaded.saveRow), snapshot };
}

function parseSaveRequest(body: unknown): {
  worldId: string;
  layoutHash: string;
  baseRevision: number;
  requestId: string;
  snapshot: unknown;
} {
  if (!isRecord(body)) {
    throw new GameServiceError(400, 'INVALID_REQUEST', '保存请求格式无效');
  }
  const worldId = body.worldId;
  const layoutHash = body.layoutHash;
  const baseRevision = body.baseRevision;
  const requestId = body.requestId;
  const snapshot = body.snapshot;
  if (typeof worldId !== 'string' || worldId.length === 0 || worldId.length > 128) {
    throw new GameServiceError(400, 'INVALID_REQUEST', 'worldId 无效');
  }
  if (typeof layoutHash !== 'string' || !/^[0-9a-f]{64}$/.test(layoutHash)) {
    throw new GameServiceError(400, 'INVALID_REQUEST', 'layoutHash 无效');
  }
  if (typeof baseRevision !== 'number' || !Number.isSafeInteger(baseRevision) || baseRevision < 0) {
    throw new GameServiceError(400, 'INVALID_REQUEST', 'baseRevision 无效');
  }
  if (typeof requestId !== 'string' || !/^[A-Za-z0-9._-]{8,100}$/.test(requestId)) {
    throw new GameServiceError(400, 'INVALID_REQUEST', 'requestId 无效');
  }
  if (!isRecord(snapshot)) {
    throw new GameServiceError(400, 'INVALID_SNAPSHOT', '存档快照必须是对象');
  }
  return { worldId, layoutHash, baseRevision, requestId, snapshot };
}

function isBusyError(error: unknown): boolean {
  const message = String((error as { message?: string })?.message ?? '');
  const code = String((error as { code?: string })?.code ?? '');
  return (
    code.includes('SQLITE_BUSY') ||
    code.includes('SQLITE_LOCKED') ||
    /database is locked|SQLITE_BUSY|SQLITE_LOCKED/i.test(message)
  );
}

async function delay(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function withWriteTransaction<T>(client: Client, fn: (tx: Tx) => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 5; attempt++) {
    let tx: Tx | null = null;
    try {
      tx = await client.transaction('write');
      const result = await fn(tx);
      await tx.commit();
      return result;
    } catch (error) {
      lastError = error;
      if (tx) {
        try {
          await tx.rollback();
        } catch {
          // Transaction may already be closed/rolled back; preserve the original error.
        }
      }
      if (isBusyError(error) && attempt < 4) {
        await delay(40 * (attempt + 1));
        continue;
      }
      throw error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('write transaction failed');
}

async function selectRevisionByRequestId(client: Client | Tx, requestId: string): Promise<RevisionRow | null> {
  const result = await client.execute({
    sql:
      'SELECT sr.id, sr.save_id, s.world_id, sr.revision, sr.request_id, sr.request_hash, sr.object_key, sr.sha256, sr.size_bytes, sr.created_at ' +
      'FROM save_revisions sr JOIN saves s ON s.id = sr.save_id WHERE sr.request_id = ? LIMIT 1',
    args: [requestId],
  });
  return result.rows.length > 0 ? (result.rows[0] as unknown as RevisionRow) : null;
}

async function safeDeleteObject(storage: SnapshotStorage, key: string): Promise<void> {
  try {
    await storage.delete(key);
  } catch {
    // Orphan cleanup is best effort; never fail an otherwise committed save because cleanup failed.
  }
}

async function cleanupOldRevisions(
  deps: GameServiceDeps,
  saveId: string,
  currentObjectKey: string,
): Promise<void> {
  try {
    const revisions = await deps.client.execute({
      sql: 'SELECT id, object_key FROM save_revisions WHERE save_id = ? ORDER BY revision DESC',
      args: [saveId],
    });
    const rows = revisions.rows as unknown as Array<{ id: string; object_key: string }>;
    for (let index = deps.config.keepRevisions; index < rows.length; index++) {
      const row = rows[index];
      if (row.object_key === currentObjectKey) continue;
      try {
        await deps.storage.delete(row.object_key);
        await deps.client.execute({
          sql: 'DELETE FROM save_revisions WHERE id = ? AND object_key = ?',
          args: [row.id, row.object_key],
        });
      } catch {
        console.warn('[storage] failed to clean an old snapshot revision; will retry on a later save');
      }
    }
  } catch {
    console.warn('[storage] failed to list old snapshot revisions for cleanup');
  }
}

export async function saveGame(
  deps: GameServiceDeps,
  userId: string,
  rawBody: unknown,
): Promise<SaveGameResult> {
  const body = parseSaveRequest(rawBody);
  const loaded = await loadWorldAndSave(deps.client, userId);
  if (!loaded) {
    throw new GameServiceError(409, 'WORLD_NOT_INITIALIZED', '请先进入基地完成初始化');
  }
  const { world, saveRow } = loaded;

  if (body.worldId !== world.worldId || body.layoutHash !== world.layoutHash) {
    throw new GameServiceError(422, 'WORLD_MISMATCH', '存档的 worldId 或 layoutHash 与账号绑定地图不一致');
  }

  const validation = validateGameStateSnapshot(body.snapshot, world);
  if (!validation.ok) {
    throw new GameServiceError(400, 'INVALID_SNAPSHOT', validation.error);
  }
  const normalized = validation.state;
  const snapshotJson = canonicalJson(normalized);
  const uncompressedBytes = Buffer.byteLength(snapshotJson, 'utf8');
  if (uncompressedBytes > deps.config.maxSnapshotUncompressedBytes) {
    throw new GameServiceError(413, 'SNAPSHOT_TOO_LARGE', '存档快照超过 5 MiB 上限，请导出本地备份并减少建筑规模');
  }
  const snapshotSha = sha256Hex(Buffer.from(snapshotJson, 'utf8'));
  const requestHash = sha256Hex(
    ['v1', world.worldId, world.layoutHash, String(body.baseRevision), snapshotSha].join('|'),
  );

  // Idempotent retry check comes before version/conflict checks by design.
  const existingByRequest = await selectRevisionByRequestId(deps.client, body.requestId);
  if (existingByRequest) {
    if (existingByRequest.save_id !== saveRow.id || existingByRequest.request_hash !== requestHash) {
      throw new GameServiceError(409, 'IDEMPOTENCY_CONFLICT', '相同 requestId 已用于另一份保存内容');
    }
    return {
      save: { ...sha256FromRow(existingByRequest), schemaVersion: normalized.schemaVersion },
      idempotent: true,
    };
  }

  if (body.baseRevision !== Number(saveRow.revision)) {
    throw new GameServiceError(
      409,
      'VERSION_CONFLICT',
      '云端存档已被其他设备更新，请先导出本地草稿或重新加载云端版本',
      {
        currentRevision: Number(saveRow.revision),
        lastSavedAt: saveRow.last_saved_at,
        worldId: world.worldId,
        layoutHash: world.layoutHash,
      },
    );
  }

  const compressed = gzipSync(Buffer.from(snapshotJson, 'utf8'), { level: 9 });
  if (compressed.length > deps.config.maxSnapshotCompressedBytes) {
    throw new GameServiceError(413, 'SNAPSHOT_TOO_LARGE', '压缩后的存档超过 2 MiB 上限，请减少建筑规模');
  }
  const compressedSha = sha256Hex(compressed);
  const targetRevision = Number(saveRow.revision) + 1;
  const objectKey = 'saves/' + userId + '/' + saveRow.id + '/' + targetRevision + '-' + body.requestId + '.json.gz';
  const now = deps.now ?? (() => new Date());
  const nowIso = now().toISOString();

  try {
    await deps.storage.put(objectKey, compressed);
  } catch {
    // With insert-only object storage, a concurrent identical request can lose the
    // object upload race after the other request already committed. Check idempotency
    // before surfacing an upload error.
    try {
      const alreadyCommitted = await selectRevisionByRequestId(deps.client, body.requestId);
      if (
        alreadyCommitted &&
        alreadyCommitted.save_id === saveRow.id &&
        alreadyCommitted.request_hash === requestHash
      ) {
        return {
          save: { ...sha256FromRow(alreadyCommitted), schemaVersion: normalized.schemaVersion },
          idempotent: true,
        };
      }
    } catch {
      // Fall through to the upload error.
    }
    throw new GameServiceError(502, 'SNAPSHOT_UPLOAD_FAILED', '云存档快照上传失败，请稍后重试');
  }

  type CommitResult =
    | { kind: 'saved'; lastSavedAt: string }
    | { kind: 'existing'; row: RevisionRow }
    | { kind: 'idempotency_conflict' }
    | { kind: 'version_conflict'; currentRevision: number; lastSavedAt: string | null };

  let result: CommitResult;
  try {
    result = await withWriteTransaction(deps.client, async (tx) => {
      const existingInTx = await selectRevisionByRequestId(tx, body.requestId);
      if (existingInTx) {
        if (existingInTx.save_id !== saveRow.id || existingInTx.request_hash !== requestHash) {
          return { kind: 'idempotency_conflict' };
        }
        return { kind: 'existing', row: existingInTx };
      }
      const currentResult = await tx.execute({
        sql: 'SELECT revision, last_saved_at FROM saves WHERE id = ? LIMIT 1',
        args: [saveRow.id],
      });
      const current = currentResult.rows[0] as unknown as { revision: number; last_saved_at: string | null };
      if (!current || Number(current.revision) !== body.baseRevision) {
        return {
          kind: 'version_conflict',
          currentRevision: current ? Number(current.revision) : Number(saveRow.revision),
          lastSavedAt: current?.last_saved_at ?? saveRow.last_saved_at,
        };
      }
      const update = await tx.execute({
        sql: `UPDATE saves
              SET revision = ?, snapshot_key = ?, sha256 = ?, size_bytes = ?, schema_version = ?, last_saved_at = ?
              WHERE id = ? AND revision = ?`,
        args: [
          targetRevision,
          objectKey,
          compressedSha,
          compressed.length,
          normalized.schemaVersion,
          nowIso,
          saveRow.id,
          body.baseRevision,
        ],
      });
      if (update.rowsAffected !== 1) {
        return {
          kind: 'version_conflict',
          currentRevision: Number(current.revision),
          lastSavedAt: current.last_saved_at,
        };
      }
      await tx.execute({
        sql: `INSERT INTO save_revisions
              (id, save_id, revision, request_id, request_hash, object_key, sha256, size_bytes, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          randomUUID(),
          saveRow.id,
          targetRevision,
          body.requestId,
          requestHash,
          objectKey,
          compressedSha,
          compressed.length,
          nowIso,
        ],
      });
      return { kind: 'saved', lastSavedAt: nowIso };
    });
  } catch {
    // A timeout/connection error may leave the result ambiguous: check whether the
    // request actually committed before deleting the uploaded object.
    try {
      const maybeCommitted = await selectRevisionByRequestId(deps.client, body.requestId);
      if (
        maybeCommitted &&
        maybeCommitted.save_id === saveRow.id &&
        maybeCommitted.request_hash === requestHash
      ) {
        if (maybeCommitted.object_key !== objectKey) await safeDeleteObject(deps.storage, objectKey);
        return {
          save: { ...sha256FromRow(maybeCommitted), schemaVersion: normalized.schemaVersion },
          idempotent: false,
        };
      }
    } catch {
      // Fall through to cleanup and a retryable error.
    }
    await safeDeleteObject(deps.storage, objectKey);
    throw new GameServiceError(503, 'SAVE_COMMIT_FAILED', '云存档索引写入失败，本设备未同步草稿仍保留，请重试');
  }

  if (result.kind === 'existing') {
    if (result.row.object_key !== objectKey) await safeDeleteObject(deps.storage, objectKey);
    return {
      save: { ...sha256FromRow(result.row), schemaVersion: normalized.schemaVersion },
      idempotent: true,
    };
  }
  if (result.kind === 'idempotency_conflict') {
    await safeDeleteObject(deps.storage, objectKey);
    throw new GameServiceError(409, 'IDEMPOTENCY_CONFLICT', '相同 requestId 已用于另一份保存内容');
  }
  if (result.kind === 'version_conflict') {
    await safeDeleteObject(deps.storage, objectKey);
    throw new GameServiceError(
      409,
      'VERSION_CONFLICT',
      '云端存档已被其他设备更新，请先导出本地草稿或重新加载云端版本',
      {
        currentRevision: result.currentRevision,
        lastSavedAt: result.lastSavedAt,
        worldId: world.worldId,
        layoutHash: world.layoutHash,
      },
    );
  }

  await cleanupOldRevisions(deps, saveRow.id, objectKey);
  return {
    save: {
      revision: targetRevision,
      lastSavedAt: nowIso,
      schemaVersion: normalized.schemaVersion,
      sha256: compressedSha,
      sizeBytes: compressed.length,
    },
    idempotent: false,
  };
}
