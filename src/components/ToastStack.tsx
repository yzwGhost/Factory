import { useEffect } from 'react';
import { useGameStore, type ToastItem } from '../editor/gameStore';

function ToastCard({ toast }: { toast: ToastItem }) {
  const dismissToast = useGameStore((state) => state.dismissToast);
  useEffect(() => {
    const timer = window.setTimeout(
      () => dismissToast(toast.id),
      toast.tone === 'error' ? 5200 : 3400,
    );
    return () => window.clearTimeout(timer);
  }, [toast.id, toast.tone, dismissToast]);

  return (
    <div
      className={'toast toast--' + toast.tone}
      role={toast.tone === 'error' ? 'alert' : 'status'}
    >
      <span className="toast__mark" aria-hidden="true">
        {toast.tone === 'success' ? '✓' : toast.tone === 'error' ? '!' : toast.tone === 'warning' ? '⚠' : 'i'}
      </span>
      <span className="toast__message">{toast.message}</span>
      <button
        type="button"
        className="toast__close"
        aria-label="关闭提示"
        onClick={() => dismissToast(toast.id)}
      >
        ×
      </button>
    </div>
  );
}

export function ToastStack() {
  const toasts = useGameStore((state) => state.toasts);
  if (toasts.length === 0) return null;
  return (
    <div className="toast-stack" aria-live="polite" aria-atomic="false">
      {toasts.map((toast) => (
        <ToastCard key={toast.id} toast={toast} />
      ))}
    </div>
  );
}
