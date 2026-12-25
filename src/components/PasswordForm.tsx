import { useState, type FormEvent } from 'react';
import { ApiError, changePassword } from '../app/api';
import { Brand } from './Brand';
import { Eye, EyeOff } from 'lucide-react';
import { Icon } from './Icon';

interface PasswordFormProps {
  mode: 'forced' | 'voluntary';
  onSuccess: () => void;
  onCancel?: () => void;
  onLogout?: () => void;
}

interface SecureFieldProps {
  id: string;
  label: string;
  value: string;
  visible: boolean;
  onToggle: () => void;
  onChange: (value: string) => void;
  placeholder: string;
  autoComplete: string;
  busy: boolean;
  error?: boolean;
  autoFocus?: boolean;
}

function SecureField({
  id,
  label,
  value,
  visible,
  onToggle,
  onChange,
  placeholder,
  autoComplete,
  busy,
  error,
  autoFocus,
}: SecureFieldProps) {
  return (
    <div className="password-field">
      <label htmlFor={id}>{label}</label>
      <div className={'form-field form-field--with-action' + (error ? ' has-error' : '')}>
        <input
          id={id}
          name={id}
          type={visible ? 'text' : 'password'}
          value={value}
          placeholder={placeholder}
          autoComplete={autoComplete}
          disabled={busy}
          autoFocus={autoFocus}
          aria-invalid={error ? true : undefined}
          onChange={(event) => onChange(event.target.value)}
        />
        <button
          type="button"
          className="eye-button"
          aria-label={visible ? '隐藏' + label : '显示' + label}
          aria-pressed={visible}
          title={visible ? '隐藏' : '显示'}
          onClick={onToggle}
        >
          <Icon icon={visible ? EyeOff : Eye} size={16} />
        </button>
      </div>
    </div>
  );
}

function PasswordFormBody({ mode, onSuccess, onCancel, onLogout }: PasswordFormProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setError(null);
    if (!currentPassword || !newPassword || !confirmPassword) {
      setError('请填写当前密码、新密码和确认密码');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('两次输入的新密码不一致');
      return;
    }
    if (newPassword.length < 12) {
      setError('新密码至少需要 12 个字符');
      return;
    }
    if (newPassword === currentPassword) {
      setError('新密码不能与当前密码相同');
      return;
    }
    setBusy(true);
    try {
      await changePassword(currentPassword, newPassword);
      onSuccess();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('密码修改失败，请稍后重试');
      }
      setBusy(false);
    }
  };

  return (
    <>
      <header className="password-head">
        <Brand large={mode === 'forced'} />
        <h1>{mode === 'forced' ? '修改初始密码' : '修改密码'}</h1>
        <p>
          {mode === 'forced'
            ? '首次登录需先设置新的强密码，完成后所有设备将退出登录，请使用新密码重新登录。'
            : '修改后所有设备将退出登录，请使用新密码重新登录。账号与永久地图不会改变。'}
        </p>
      </header>
      <form className="auth-form password-form" onSubmit={(event) => void handleSubmit(event)} autoComplete="off" noValidate>
        <SecureField
          id="current-password"
          label="当前密码"
          value={currentPassword}
          visible={showCurrent}
          onToggle={() => setShowCurrent((value) => !value)}
          onChange={setCurrentPassword}
          placeholder="请输入当前密码"
          autoComplete="current-password"
          busy={busy}
          autoFocus
        />
        <SecureField
          id="new-password"
          label="新密码"
          value={newPassword}
          visible={showNew}
          onToggle={() => setShowNew((value) => !value)}
          onChange={setNewPassword}
          placeholder="至少 12 个字符"
          autoComplete="new-password"
          busy={busy}
        />
        <SecureField
          id="confirm-password"
          label="确认新密码"
          value={confirmPassword}
          visible={showConfirm}
          onToggle={() => setShowConfirm((value) => !value)}
          onChange={setConfirmPassword}
          placeholder="再次输入新密码"
          autoComplete="new-password"
          busy={busy}
          error={!!confirmPassword && newPassword !== confirmPassword}
        />
        <ul className="password-hints">
          <li>至少 12 个字符</li>
          <li>包含至少两类字符（大小写字母、数字或符号）</li>
          <li>不能包含账号名、常见弱口令或连续序列</li>
          <li>修改成功后所有旧会话立即失效</li>
        </ul>
        <div className="form-error-slot" aria-live="assertive">
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
        </div>
        <div className="password-actions">
          {mode === 'voluntary' && onCancel ? (
            <button type="button" className="button button--ghost" disabled={busy} onClick={onCancel}>
              取消
            </button>
          ) : null}
          <button type="submit" className="signin-button signin-button--compact" disabled={busy}>
            {busy ? '正在修改…' : '确认修改密码'}
          </button>
        </div>
        {mode === 'forced' && onLogout ? (
          <button
            type="button"
            className="link-button password-logout"
            disabled={busy}
            onClick={onLogout}
          >
            退出登录
          </button>
        ) : null}
      </form>
    </>
  );
}

export function ChangePasswordPage({ onSuccess, onLogout }: { onSuccess: () => void; onLogout: () => void }) {
  return (
    <main className="auth-screen">
      <section className="auth-card password-card">
        <PasswordFormBody mode="forced" onSuccess={onSuccess} onLogout={onLogout} />
      </section>
    </main>
  );
}

export function PasswordDialog({ onSuccess, onCancel }: { onSuccess: () => void; onCancel: () => void }) {
  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div className="modal-card password-modal" role="dialog" aria-modal="true" aria-label="修改密码">
        <PasswordFormBody mode="voluntary" onSuccess={onSuccess} onCancel={onCancel} />
      </div>
    </div>
  );
}
