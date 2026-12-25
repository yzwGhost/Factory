import { useRef, useState, type FormEvent } from 'react';
import { ApiError, login, type AccountUser } from '../app/api';
import { Brand } from './Brand';
import { Eye, EyeOff } from 'lucide-react';
import { Icon } from './Icon';

interface LoginPageProps {
  onLoggedIn: (user: AccountUser) => void;
  notice?: string | null;
  onClearNotice?: () => void;
}

export function LoginPage({ onLoggedIn, notice, onClearNotice }: LoginPageProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    onClearNotice?.();
    setError(null);
    const trimmedUsername = username.trim();
    if (!trimmedUsername || !password) {
      setError('请输入账号和密码');
      return;
    }
    setBusy(true);
    try {
      const result = await login(trimmedUsername, password);
      onLoggedIn(result.user);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'RATE_LIMITED') {
          setError(err.message);
        } else if (err.status === 401) {
          setError('账号或密码错误');
        } else if (err.status === 0) {
          setError(err.message);
        } else {
          setError(err.message);
        }
      } else {
        setError('登录失败，请稍后重试');
      }
      setPassword('');
      setBusy(false);
      window.requestAnimationFrame(() => passwordRef.current?.focus());
    }
  };

  return (
    <main className="auth-screen">
      <section className="auth-card login-card" aria-labelledby="login-title">
        <Brand large />
        <h1 id="login-title" className="sr-only">
          Node Factory 登录
        </h1>
        {notice ? (
          <div className="auth-notice" role="status">
            {notice}
          </div>
        ) : null}
        <form className="auth-form" onSubmit={(event) => void handleSubmit(event)} autoComplete="off" noValidate>
          <label htmlFor="login-username">账号</label>
          <div className={'form-field' + (error ? ' has-error' : '')}>
            <input
              id="login-username"
              name="username"
              type="text"
              value={username}
              placeholder="请输入账号"
              autoComplete="off"
              autoFocus
              spellCheck={false}
              autoCapitalize="none"
              aria-invalid={error ? true : undefined}
              onChange={(event) => setUsername(event.target.value)}
              disabled={busy}
            />
          </div>
          <label htmlFor="login-password">密码</label>
          <div className={'form-field form-field--with-action' + (error ? ' has-error' : '')}>
            <input
              ref={passwordRef}
              id="login-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              value={password}
              placeholder="请输入密码"
              autoComplete="off"
              aria-invalid={error ? true : undefined}
              onChange={(event) => setPassword(event.target.value)}
              disabled={busy}
            />
            <button
              type="button"
              className="eye-button"
              aria-label={showPassword ? '隐藏密码' : '显示密码'}
              aria-pressed={showPassword}
              title={showPassword ? '隐藏密码' : '显示密码'}
              tabIndex={0}
              onClick={() => setShowPassword((value) => !value)}
            >
              <Icon icon={showPassword ? EyeOff : Eye} size={16} />
            </button>
          </div>
          <div className="form-error-slot" aria-live="assertive">
            {error ? (
              <p className="form-error" role="alert">
                {error}
              </p>
            ) : null}
          </div>
          <button type="submit" className="signin-button" disabled={busy}>
            {busy ? '登录中…' : '登录'}
          </button>
        </form>
      </section>
    </main>
  );
}
