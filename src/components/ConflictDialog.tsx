import { useState } from 'react';
import { useGameStore } from '../editor/gameStore';
import {
  exportBackup,
  overwriteCloudWithLocal,
  reloadCloudVersion,
} from '../app/cloudSync';
import { formatDateTime } from '../app/format';
import { Download, RefreshCw, TriangleAlert } from 'lucide-react';
import { Icon } from './Icon';

export function ConflictDialog() {
  const conflict = useGameStore((state) => state.pendingCloudConflict);
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const [busy, setBusy] = useState<'reload' | 'overwrite' | null>(null);
  if (!conflict) return null;

  const handleReload = async () => {
    setBusy('reload');
    setConfirmOverwrite(false);
    try {
      await reloadCloudVersion();
    } finally {
      setBusy(null);
    }
  };

  const handleOverwrite = async () => {
    if (!confirmOverwrite) {
      setConfirmOverwrite(true);
      return;
    }
    setBusy('overwrite');
    try {
      await overwriteCloudWithLocal();
    } finally {
      setBusy(null);
      setConfirmOverwrite(false);
    }
  };

  return (
    <div className="modal-backdrop" role="presentation">
      <div className="modal-card conflict-dialog" role="alertdialog" aria-modal="true" aria-labelledby="conflict-title">
        <div className="modal-card__head">
          <span className="modal-badge modal-badge--blocked" aria-hidden="true">
            <Icon icon={TriangleAlert} size={18} />
          </span>
          <div>
            <h2 id="conflict-title">云端版本冲突</h2>
            <p>
              云端存档已被其他设备更新到版本 <span className="mono">{conflict.currentRevision}</span>
              {conflict.lastSavedAt ? '（' + formatDateTime(conflict.lastSavedAt) + '）' : ''}。
              本设备仍有未同步草稿，系统不会静默覆盖云端。
            </p>
          </div>
        </div>
        <div className="conflict-options">
          <div className="conflict-option">
            <strong>先保留本设备草稿</strong>
            <span>导出只读 JSON 草稿作为本地备份，再决定如何继续。草稿导出不会修改云端或本机状态。</span>
          </div>
          <div className="conflict-option">
            <strong>使用其他设备的最新进度</strong>
            <span>重新加载云端版本会丢弃本设备未同步的草稿；建筑、连线、库存和批次以云端为准。</span>
          </div>
          <div className="conflict-option conflict-option--danger">
            <strong>用本设备草稿覆盖云端</strong>
            <span>
              不会合并生产状态。确认后将重新获得最新版本号，并通过正常版本检查提交本设备草稿；覆盖前请先导出备份。
            </span>
          </div>
        </div>
        <p className="modal-note">
          世界与地图保持同一账号的永久绑定，任何选择都不会重新生成地图或切换存档。
        </p>
        <div className="modal-actions modal-actions--stack">
          <div className="modal-actions__row">
            <button
              type="button"
              className="button button--ghost"
              disabled={busy !== null}
              onClick={() => exportBackup('draft')}
            >
              <Icon icon={Download} size={15} /> 导出本地草稿
            </button>
            <button
              type="button"
              className="button button--primary"
              disabled={busy !== null}
              onClick={() => void handleReload()}
            >
              {busy === 'reload' ? '加载中…' : (<><Icon icon={RefreshCw} size={15} /> 重新加载云端版本</>)}
            </button>
          </div>
          <div className="modal-actions__row">
            <button
              type="button"
              className={'button ' + (confirmOverwrite ? 'button--danger' : 'button--outline-danger')}
              disabled={busy !== null}
              onClick={() => void handleOverwrite()}
            >
              {busy === 'overwrite'
                ? '正在覆盖…'
                : confirmOverwrite
                  ? '再次点击：确认覆盖云端'
                  : '用本设备草稿覆盖云端'}
            </button>
            {confirmOverwrite && busy === null ? (
              <button
                type="button"
                className="button button--ghost"
                onClick={() => setConfirmOverwrite(false)}
              >
                取消覆盖
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
