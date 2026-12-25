import { useEffect, useRef, useState } from 'react';
import { useGameStore } from '../editor/gameStore';
import {
  ApiError,
  logout,
  logoutAll,
} from '../app/api';
import {
  exportBackup,
  flushBeforeLogout,
  saveNow,
  stopAutoSave,
} from '../app/cloudSync';
import { formatSavedTime } from '../app/format';
import {
  ChevronDown,
  ChevronUp,
  Download,
  KeyRound,
  LogOut,
  Pause,
  Play,
  PowerOff,
  Save,
} from 'lucide-react';
import { Brand } from './Brand';
import { Icon } from './Icon';

interface CloudStatusView {
  text: string;
  tone: string;
  pulse?: boolean;
}

function getCloudStatusView(saveStatus: string): CloudStatusView {
  switch (saveStatus) {
    case 'dirty':
      return { text: '待同步', tone: 'warning' };
    case 'saving':
      return { text: '保存中…', tone: 'accent', pulse: true };
    case 'synced':
      return { text: '云端已同步', tone: 'running' };
    case 'error':
      return { text: '保存失败', tone: 'blocked' };
    case 'conflict':
      return { text: '版本冲突', tone: 'warning' };
    default:
      return { text: '尚未保存', tone: 'idle' };
  }
}

export function TopBar() {
  const account = useGameStore((state) => state.account);
  const playSpeed = useGameStore((state) => state.gameState?.playSpeed ?? 0);
  const lastSpeed = useGameStore((state) => state.lastSpeed);
  const setPlaySpeed = useGameStore((state) => state.setPlaySpeed);
  const saveStatus = useGameStore((state) => state.saveStatus);
  const lastSavedAt = useGameStore((state) => state.lastSavedAt);
  const saveError = useGameStore((state) => state.saveError);
  const accountMenuOpen = useGameStore((state) => state.accountMenuOpen);
  const toggleAccountMenu = useGameStore((state) => state.toggleAccountMenu);
  const closeAccountMenu = useGameStore((state) => state.closeAccountMenu);
  const pushToast = useGameStore((state) => state.pushToast);
  const [loggingOut, setLoggingOut] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        closeAccountMenu();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeAccountMenu();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [accountMenuOpen, closeAccountMenu]);

  if (!account) return null;
  const cloud = getCloudStatusView(saveStatus);
  const cloudTitle =
    (lastSavedAt ? '上次成功保存：' + formatSavedTime(lastSavedAt) + '；' : '') +
    (saveError ? '最近错误：' + saveError : '云端存档采用乐观版本控制与自动保存');

  const handleLogout = async (allDevices: boolean) => {
    if (loggingOut) return;
    setLoggingOut(true);
    closeAccountMenu();
    try {
      await flushBeforeLogout();
      if (allDevices) await logoutAll();
      else await logout();
    } catch (error) {
      if (error instanceof ApiError && error.status !== 401 && error.status !== 0) {
        pushToast(error.message, 'warning');
      }
      // Even if the network request failed, clear local account data and show the login page.
    } finally {
      stopAutoSave();
      useGameStore.getState().resetGame();
      window.dispatchEvent(
        new CustomEvent('nf:logged-out', {
          detail: {
            notice: allDevices ? '已退出所有设备，请重新登录' : '已安全退出登录',
          },
        }),
      );
    }
  };

  return (
    <header className="top-bar">
      <Brand />
      <span className="bar-divider" aria-hidden="true" />
      <div className="base-name" title="账号永久绑定的唯一工业基地">
        <span className="base-signal" aria-hidden="true" />
        我的工业基地
      </div>
      <div className="top-bar__spacer" />

      <div className="segmented" role="group" aria-label="模拟运行控制">
        <button
          type="button"
          className={playSpeed > 0 ? 'is-active' : ''}
          aria-pressed={playSpeed > 0}
          title="运行模拟（保持上次倍率）"
          onClick={() => setPlaySpeed(lastSpeed)}
        >
          <Icon icon={Play} size={14} /> 运行
        </button>
        <button
          type="button"
          className={playSpeed === 0 ? 'is-active' : ''}
          aria-pressed={playSpeed === 0}
          title="暂停模拟；暂停时游戏时间与统计不流逝"
          onClick={() => setPlaySpeed(0)}
        >
          <Icon icon={Pause} size={14} /> 暂停
        </button>
      </div>

      <div className="segmented segmented--speed" role="group" aria-label="模拟倍率">
        <button
          type="button"
          className={playSpeed === 1 ? 'is-active' : ''}
          aria-pressed={playSpeed === 1}
          title="1× 运行"
          onClick={() => setPlaySpeed(1)}
        >
          1×
        </button>
        <button
          type="button"
          className={playSpeed === 2 ? 'is-active' : ''}
          aria-pressed={playSpeed === 2}
          title="2× 运行：只加快 tick 频率，不改变每 tick 规则"
          onClick={() => setPlaySpeed(2)}
        >
          2×
        </button>
      </div>

      <span className="bar-divider" aria-hidden="true" />

      <div className={'cloud-status cloud-status--' + cloud.tone} title={cloudTitle}>
        <span
          className={'cloud-dot' + (cloud.pulse ? ' cloud-dot--pulse' : '')}
          aria-hidden="true"
        />
        <span className="cloud-status__text">{cloud.text}</span>
        {lastSavedAt && saveStatus !== 'saving' ? (
          <small className="mono">{formatSavedTime(lastSavedAt)}</small>
        ) : null}
      </div>

      <button
        type="button"
        className="tool-button"
        title="立即保存到云端（未改动时不上传）"
        disabled={saveStatus === 'saving' || saveStatus === 'conflict'}
        onClick={() => void saveNow({ manual: true })}
      >
        <Icon icon={Save} size={14} /> 保存
      </button>

      <div className="account" ref={menuRef}>
        <button
          type="button"
          className="account__trigger"
          aria-haspopup="menu"
          aria-expanded={accountMenuOpen}
          title="账号菜单"
          onClick={toggleAccountMenu}
        >
          <span className="avatar" aria-hidden="true">
            {account.username.slice(0, 1).toUpperCase()}
          </span>
          <span className="account__name">{account.username}</span>
          <span className="account__chevron" aria-hidden="true">
            <Icon icon={accountMenuOpen ? ChevronUp : ChevronDown} size={14} />
          </span>
        </button>
        {accountMenuOpen ? (
          <div className="account-menu" role="menu" aria-label="账号菜单">
            <div className="account-menu__head">
              <strong>{account.username}</strong>
              <small>已登录 · 单一永久基地</small>
            </div>
            <button
              type="button"
              role="menuitem"
              className="account-menu__item"
              disabled={loggingOut}
              onClick={() => {
                closeAccountMenu();
                window.dispatchEvent(new CustomEvent('nf:change-password-requested'));
              }}
            >
              <Icon icon={KeyRound} size={14} /> 修改密码
            </button>
            <button
              type="button"
              role="menuitem"
              className="account-menu__item"
              disabled={loggingOut}
              onClick={() => {
                closeAccountMenu();
                exportBackup('backup');
              }}
            >
              <Icon icon={Download} size={14} /> 导出只读备份
            </button>
            <div className="account-menu__divider" />
            <button
              type="button"
              role="menuitem"
              className="account-menu__item"
              disabled={loggingOut}
              onClick={() => void handleLogout(false)}
            >
              <Icon icon={LogOut} size={14} /> {loggingOut ? '正在退出…' : '退出登录'}
            </button>
            <button
              type="button"
              role="menuitem"
              className="account-menu__item account-menu__item--danger"
              disabled={loggingOut}
              onClick={() => void handleLogout(true)}
            >
              <Icon icon={PowerOff} size={14} /> 退出所有设备
            </button>
          </div>
        ) : null}
      </div>
    </header>
  );
}
