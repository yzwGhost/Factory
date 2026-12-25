import { useGameStore } from '../editor/gameStore';
import { TriangleAlert } from 'lucide-react';
import { Icon } from './Icon';

const ACTION_LABELS: Record<string, string> = {
  delete: '确认删除',
  recipe: '确认更换配方',
  storage: '确认更换物料',
  mining_binding: '确认更换绑定',
};

export function ConfirmDialog() {
  const pending = useGameStore((state) => state.pendingConfirm);
  const cancelPending = useGameStore((state) => state.cancelPending);
  const confirmPending = useGameStore((state) => state.confirmPending);

  if (!pending) return null;
  const { conflict, action } = pending;
  const confirmLabel =
    action.type === 'delete' && conflict.kind === 'delete' && conflict.lines[0]?.includes('建筑')
      ? '确认拆除'
      : ACTION_LABELS[action.type] ?? '确认';

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) cancelPending();
      }}
    >
      <div className="modal-card confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
        <div className="modal-card__head">
          <span className="modal-badge modal-badge--warning" aria-hidden="true">
            <Icon icon={TriangleAlert} size={18} />
          </span>
          <div>
            <h2 id="confirm-title">{conflict.title}</h2>
            <p>{conflict.message}</p>
          </div>
        </div>
        {conflict.lines.length > 0 ? (
          <ul className="confirm-lines">
            {conflict.lines.map((line, index) => (
              <li key={index}>{line}</li>
            ))}
          </ul>
        ) : null}
        {conflict.kind === 'delete' ? (
          <p className="modal-note">取消不会改变当前建筑、连线或库存。</p>
        ) : (
          <p className="modal-note">取消不会改变当前配方、物料、连线或库存。</p>
        )}
        <div className="modal-actions">
          <button type="button" className="button button--ghost" autoFocus onClick={cancelPending}>
            取消
          </button>
          <button
            type="button"
            className={'button ' + (conflict.kind === 'delete' ? 'button--danger' : 'button--primary')}
            onClick={confirmPending}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
