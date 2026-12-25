import { useReactFlow } from '@xyflow/react';
import { useGameStore } from '../editor/gameStore';
import { formatSavedTime } from '../app/format';
import { ChartColumn, Maximize, Minus, Plus } from 'lucide-react';
import { Icon } from './Icon';

export function StatusBar() {
  const world = useGameStore((state) => state.world);
  const gameState = useGameStore((state) => state.gameState);
  const zoom = useGameStore((state) => state.zoom);
  const statsOpen = useGameStore((state) => state.statsOpen);
  const toggleStats = useGameStore((state) => state.toggleStats);
  const lastSavedAt = useGameStore((state) => state.lastSavedAt);
  const { fitView, zoomIn, zoomOut } = useReactFlow();

  if (!world || !gameState) return null;
  const buildingCount = Object.keys(gameState.buildingNodes).length;
  const connectionCount = gameState.connections.length;
  const zonesCount = world.resourceZoneNodes.length;
  const paused = gameState.playSpeed === 0;
  const speedLabel = paused ? '已暂停' : gameState.playSpeed === 2 ? '2×' : '1×';

  return (
    <footer className="status-bar">
      <div className="status-bar__group">
        <span className="status-dot" data-tone={paused ? 'paused' : 'running'} aria-hidden="true" />
        <span className="status-bar__sim">
          {paused ? '模拟已暂停' : '模拟运行中'} · <span className="mono">{speedLabel}</span>
        </span>
      </div>
      <span className="bar-divider bar-divider--small" aria-hidden="true" />
      <div className="status-bar__group status-bar__counts">
        <span>
          建筑 <b className="mono">{buildingCount}</b>
        </span>
        <span>
          矿区 <b className="mono">{zonesCount}</b>
        </span>
        <span>
          连接 <b className="mono">{connectionCount}</b>
        </span>
        {lastSavedAt ? (
          <span className="status-bar__saved muted">
            上次保存 <span className="mono">{formatSavedTime(lastSavedAt)}</span>
          </span>
        ) : (
          <span className="status-bar__saved muted">尚未提交云快照</span>
        )}
      </div>
      <div className="status-bar__right">
        <span className="status-hint">
          平移 <kbd>拖拽</kbd>
        </span>
        <span className="status-hint">
          多选 <kbd>Shift</kbd>
        </span>
        <button
          type="button"
          className={'tool-button tool-button--small' + (statsOpen ? ' is-active' : '')}
          onClick={toggleStats}
          aria-pressed={statsOpen}
          title="生产总览（节点数、运行设备、各物品每分钟产量）"
        >
          <Icon icon={ChartColumn} size={14} /> 统计
        </button>
        <button
          type="button"
          className="tool-button tool-button--small"
          onClick={() => void fitView({ padding: 0.15, duration: 200 })}
          title="适应视图：显示全部矿区与建筑"
        >
          <Icon icon={Maximize} size={14} /> 适应视图
        </button>
        <div className="zoom-control" role="group" aria-label="画布缩放">
          <button
            type="button"
            aria-label="缩小画布"
            title="缩小"
            onClick={() => void zoomOut({ duration: 140 })}
          >
            <Icon icon={Minus} size={14} />
          </button>
          <span className="mono" aria-label={'当前缩放 ' + Math.round(zoom * 100) + '%'}>
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            aria-label="放大画布"
            title="放大"
            onClick={() => void zoomIn({ duration: 140 })}
          >
            <Icon icon={Plus} size={14} />
          </button>
        </div>
      </div>
    </footer>
  );
}
