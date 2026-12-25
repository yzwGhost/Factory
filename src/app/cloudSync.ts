import {
  ApiError,
  getGameSave,
  putGameSave,
  type VersionConflictDetails,
} from './api';
import { useGameStore } from '../editor/gameStore';

const AUTO_CHECK_MS = 5000;

let activeSaveToken: number | null = null;
let saveTokenSequence = 0;
let syncSessionId = 0;
let lastAttemptAt = 0;
let autoTimer: number | null = null;
let autoIntervalMs = 120_000;
let pageHideListener: (() => void) | null = null;
let currentAutoInterval = 120_000;

function store() {
  return useGameStore.getState();
}

function newRequestId(): string {
  const uuid =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
  return 'save-' + uuid;
}

function cloneSnapshot<T>(value: T): T {
  if (typeof structuredClone === 'function') return structuredClone(value);
  return JSON.parse(JSON.stringify(value)) as T;
}

function conflictDetailsFrom(details: Record<string, unknown> | undefined): VersionConflictDetails | null {
  if (!details) return null;
  const currentRevision = details.currentRevision;
  if (typeof currentRevision !== 'number' || !Number.isInteger(currentRevision) || currentRevision < 0) {
    return null;
  }
  const lastSavedAt = typeof details.lastSavedAt === 'string' ? details.lastSavedAt : null;
  const worldId = typeof details.worldId === 'string' ? details.worldId : '';
  const layoutHash = typeof details.layoutHash === 'string' ? details.layoutHash : '';
  return { currentRevision, lastSavedAt, worldId, layoutHash };
}

/** Called after bootstrap or cloud reload so timing starts from the loaded snapshot. */
export function markGameLoaded(): void {
  syncSessionId += 1;
  activeSaveToken = null;
  lastAttemptAt = Date.now();
  autoIntervalMs = currentAutoInterval;
}

export interface SaveNowOptions {
  manual?: boolean;
  keepalive?: boolean;
}

/**
 * Persists the current dynamic snapshot using optimistic CAS. Never uploads when
 * there are no local changes; retries with the same request are safe via requestId.
 */
export async function saveNow(options: SaveNowOptions = {}): Promise<boolean> {
  const manual = options.manual ?? false;
  const keepalive = options.keepalive ?? false;
  const current = store();
  if (!current.world || !current.gameState || !current.account) return false;
  if (activeSaveToken !== null) {
    if (manual && !keepalive) current.pushToast('正在保存，请稍候', 'info');
    return false;
  }
  if (current.saveStatus === 'conflict' || current.pendingCloudConflict) {
    if (manual && !keepalive) current.pushToast('请先处理云端版本冲突', 'warning');
    return false;
  }
  if (!current.dirty) {
    if (manual && !keepalive) current.pushToast('当前没有需要保存的新改动', 'info');
    return true;
  }

  const token = ++saveTokenSequence;
  activeSaveToken = token;
  const sessionAtStart = syncSessionId;
  const world = current.world;
  const accountId = current.account.id;
  const snapshot = cloneSnapshot(current.gameState);
  const baseRevision = current.saveRevision;
  const generation = current.dirtyGeneration;
  const requestId = newRequestId();
  lastAttemptAt = Date.now();
  current.cloudSaveStarted();

  try {
    const result = await putGameSave(
      {
        worldId: world.worldId,
        layoutHash: world.layoutHash,
        baseRevision,
        requestId,
        snapshot,
      },
      { keepalive },
    );
    if (sessionAtStart !== syncSessionId) return false;
    const latest = store();
    if (!latest.world || !latest.account || latest.world.worldId !== world.worldId || latest.account.id !== accountId) {
      return false;
    }
    latest.cloudSaveSucceeded(result.save, generation);
    if (manual && !keepalive) latest.pushToast('云存档已保存', 'success');
    return true;
  } catch (error) {
    if (sessionAtStart !== syncSessionId) return false;
    const latest = store();
    if (!latest.world || !latest.account) return false;
    if (error instanceof ApiError) {
      if (error.code === 'VERSION_CONFLICT') {
        const details = conflictDetailsFrom(error.details);
        if (details) {
          latest.cloudSaveConflict(details);
          return false;
        }
      }
      latest.cloudSaveFailed(error.message || '云存档保存失败');
      if (!keepalive && error.status !== 401) {
        latest.pushToast('保存失败：' + (error.message || '请稍后重试'), 'error');
      }
      return false;
    }
    latest.cloudSaveFailed('网络连接失败，请稍后重试');
    if (!keepalive) latest.pushToast('保存失败：网络连接失败，请稍后重试', 'error');
    return false;
  } finally {
    if (activeSaveToken === token) activeSaveToken = null;
  }
}

export function startAutoSave(intervalMs = 120_000): void {
  stopAutoSave();
  currentAutoInterval = intervalMs;
  autoIntervalMs = intervalMs;
  lastAttemptAt = Date.now();
  autoTimer = window.setInterval(() => {
    const current = store();
    if (!current.world || !current.account || !current.dirty) return;
    if (current.saveStatus === 'conflict' || activeSaveToken !== null) return;
    if (document.visibilityState !== 'visible') return;
    if (Date.now() - lastAttemptAt < autoIntervalMs) return;
    void saveNow({ manual: false });
  }, AUTO_CHECK_MS);
  pageHideListener = () => {
    const current = store();
    if (!current.world || !current.account || !current.dirty) return;
    if (current.saveStatus === 'conflict' || activeSaveToken !== null) return;
    // Best-effort only: browsers do not guarantee that unload requests complete.
    void saveNow({ manual: false, keepalive: true });
  };
  window.addEventListener('pagehide', pageHideListener);
}

export function stopAutoSave(): void {
  if (autoTimer !== null) {
    window.clearInterval(autoTimer);
    autoTimer = null;
  }
  if (pageHideListener) {
    window.removeEventListener('pagehide', pageHideListener);
    pageHideListener = null;
  }
}

export async function reloadCloudVersion(): Promise<boolean> {
  const current = store();
  if (!current.world || !current.account) return false;
  try {
    const result = await getGameSave();
    const latest = store();
    if (!latest.world || !latest.account) return false;
    if (result.world.worldId !== latest.world.worldId) {
      latest.pushToast('云端世界与当前账号不匹配，已拒绝加载', 'error');
      return false;
    }
    latest.reloadFromCloud(result);
    markGameLoaded();
    latest.pushToast('已重新加载云端版本', 'success');
    return true;
  } catch (error) {
    const message = error instanceof ApiError ? error.message : '网络连接失败，请稍后重试';
    store().pushToast('重新加载失败：' + message, 'error');
    return false;
  }
}

export async function overwriteCloudWithLocal(): Promise<boolean> {
  const current = store();
  const conflict = current.pendingCloudConflict;
  if (!conflict) return false;
  // Rebase onto the latest cloud revision, then use the normal guarded CAS save.
  current.adoptCloudBaseRevision(conflict.currentRevision);
  return saveNow({ manual: true });
}

export async function flushBeforeLogout(): Promise<void> {
  const current = store();
  if (!current.world || !current.account) return;
  if (current.saveStatus === 'conflict' || activeSaveToken !== null) return;
  if (!current.dirty) return;
  try {
    await saveNow({ manual: false });
  } catch {
    // Logout proceeds after best-effort save.
  }
}

export function exportBackup(mode: 'backup' | 'draft' = 'backup'): boolean {
  const current = store();
  if (!current.world || !current.gameState || !current.account) return false;
  const exportedAt = new Date();
  const payload = {
    format: 'node-factory-backup',
    formatVersion: 1,
    readOnly: true,
    note: '只读备份导出；V1 不提供玩家导入或更换地图接口。',
    exportedAt: exportedAt.toISOString(),
    account: { id: current.account.id, username: current.account.username },
    world: current.world,
    save: {
      revision: current.saveRevision,
      lastSavedAt: current.lastSavedAt,
      schemaVersion: current.gameState.schemaVersion,
      dirty: current.dirty,
      saveStatus: current.saveStatus,
      conflict: mode === 'draft' ? current.pendingCloudConflict : null,
    },
    snapshot: current.gameState,
  };
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const stamp = exportedAt.toISOString().replace(/[:.]/g, '-');
  const filename =
    'node-factory-' +
    (mode === 'draft' ? 'local-draft-' : 'backup-') +
    current.account.username +
    '-' +
    stamp +
    '.json';
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  current.pushToast(mode === 'draft' ? '本地草稿已导出' : '只读备份已导出', 'success');
  return true;
}

export function getAutoSaveIntervalMs(): number {
  return currentAutoInterval;
}
