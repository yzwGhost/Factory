import { useEffect, useState } from 'react';
import { ApiError, bootstrapGame, fetchMe, logout, type AccountUser } from './api';
import { markGameLoaded, stopAutoSave } from './cloudSync';
import { useGameStore } from '../editor/gameStore';
import { GameScreen } from './GameScreen';
import { LoginPage } from '../components/LoginPage';
import { ChangePasswordPage, PasswordDialog } from '../components/PasswordForm';
import { Brand } from '../components/Brand';

type Screen = 'loading' | 'login' | 'changePassword' | 'game' | 'loadError';

export default function App() {
  const [screen, setScreen] = useState<Screen>('loading');
  const [account, setAccount] = useState<AccountUser | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [voluntaryPasswordOpen, setVoluntaryPasswordOpen] = useState(false);

  const clearAccountState = () => {
    stopAutoSave();
    useGameStore.getState().resetGame();
    setAccount(null);
    setVoluntaryPasswordOpen(false);
  };

  const loadGame = async (user: AccountUser) => {
    setScreen('loading');
    setLoadError(null);
    try {
      const result = await bootstrapGame();
      useGameStore.getState().initializeGame({
        world: result.world,
        snapshot: result.snapshot,
        save: result.save,
        account: { id: user.id, username: user.username, mustChangePassword: user.mustChangePassword },
        autoSaveIntervalSeconds: result.autoSaveIntervalSeconds,
      });
      markGameLoaded();
      setAccount({ id: user.id, username: user.username, mustChangePassword: user.mustChangePassword });
      setScreen('game');
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 401) {
          clearAccountState();
          setNotice('登录状态已失效，请重新登录');
          setScreen('login');
          return;
        }
        if (error.code === 'PASSWORD_CHANGE_REQUIRED') {
          setScreen('changePassword');
          return;
        }
        setLoadError(error.message);
      } else {
        setLoadError('加载基地失败，请稍后重试');
      }
      setScreen('loadError');
    }
  };

  const initSession = async () => {
    setScreen('loading');
    setLoadError(null);
    try {
      const result = await fetchMe();
      setAccount(result.user);
      if (result.user.mustChangePassword) {
        setScreen('changePassword');
        return;
      }
      await loadGame(result.user);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setNotice(null);
        setScreen('login');
        return;
      }
      if (error instanceof ApiError) {
        setLoadError(error.message);
      } else {
        setLoadError('无法连接服务器，请稍后重试');
      }
      setScreen('loadError');
    }
  };

  useEffect(() => {
    void initSession();
    // Only run once on application mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onUnauthorized = () => {
      clearAccountState();
      setNotice('登录状态已失效，请重新登录');
      setScreen('login');
    };
    const onLoggedOut = (event: Event) => {
      const detail = (event as CustomEvent<{ notice?: string }>).detail;
      clearAccountState();
      setNotice(detail?.notice ?? '已退出登录');
      setScreen('login');
    };
    const onChangePasswordRequested = () => {
      if (useGameStore.getState().world) setVoluntaryPasswordOpen(true);
    };
    window.addEventListener('nf:unauthorized', onUnauthorized);
    window.addEventListener('nf:logged-out', onLoggedOut);
    window.addEventListener('nf:change-password-requested', onChangePasswordRequested);
    return () => {
      window.removeEventListener('nf:unauthorized', onUnauthorized);
      window.removeEventListener('nf:logged-out', onLoggedOut);
      window.removeEventListener('nf:change-password-requested', onChangePasswordRequested);
    };
  }, []);

  const handleLoggedIn = (user: AccountUser) => {
    setNotice(null);
    setAccount(user);
    if (user.mustChangePassword) {
      setScreen('changePassword');
      return;
    }
    void loadGame(user);
  };

  const handlePasswordChanged = () => {
    clearAccountState();
    setNotice('密码已修改，请使用新密码重新登录');
    setScreen('login');
  };

  const handleForcedLogout = async () => {
    try {
      await logout();
    } catch {
      // Local logout still clears account data and returns to login.
    }
    clearAccountState();
    setNotice('已安全退出登录');
    setScreen('login');
  };

  const handleRetryLoad = () => {
    if (account) void loadGame(account);
    else void initSession();
  };

  const handleLoadErrorLogout = async () => {
    try {
      await logout();
    } catch {
      // ignore network errors while leaving the failure screen
    }
    clearAccountState();
    setNotice('已退出登录');
    setScreen('login');
  };

  if (screen === 'loading') {
    return (
      <main className="auth-screen">
        <section className="auth-card loading-card" role="status" aria-live="polite">
          <Brand large />
          <div className="loading-spinner" aria-hidden="true" />
          <h1>正在加载基地…</h1>
          <p>同步账号绑定的永久地图与最近云端存档</p>
        </section>
      </main>
    );
  }

  if (screen === 'login') {
    return (
      <LoginPage
        notice={notice}
        onClearNotice={() => setNotice(null)}
        onLoggedIn={handleLoggedIn}
      />
    );
  }

  if (screen === 'changePassword') {
    return (
      <ChangePasswordPage onSuccess={handlePasswordChanged} onLogout={() => void handleForcedLogout()} />
    );
  }

  if (screen === 'loadError') {
    return (
      <main className="auth-screen">
        <section className="auth-card error-card" role="alert">
          <Brand large />
          <h1>基地加载失败</h1>
          <p className="error-card__message">{loadError ?? '未知错误，请稍后重试'}</p>
          <p className="error-card__hint">
            不会创建新地图，也不会清空原有进度。请检查网络后重试；如果问题持续，请联系维护者。
          </p>
          <div className="error-card__actions">
            <button type="button" className="signin-button" onClick={handleRetryLoad}>
              重试加载
            </button>
            <button type="button" className="button button--ghost" onClick={() => void handleLoadErrorLogout()}>
              退出登录
            </button>
          </div>
        </section>
      </main>
    );
  }

  return (
    <>
      <GameScreen shortcutsDisabled={voluntaryPasswordOpen} />
      {voluntaryPasswordOpen ? (
        <PasswordDialog
          onSuccess={handlePasswordChanged}
          onCancel={() => setVoluntaryPasswordOpen(false)}
        />
      ) : null}
    </>
  );
}
