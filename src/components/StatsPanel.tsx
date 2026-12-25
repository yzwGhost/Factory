import { useGameStore } from '../editor/gameStore';
import {
  getActiveDeviceCounts,
  getGlobalProductionRows,
} from '../simulation/status';
import { formatGameTicks, formatRate } from '../app/format';
import { X } from 'lucide-react';
import { ItemGlyph } from './ItemGlyph';
import { Icon } from './Icon';

export function StatsPanel() {
  const open = useGameStore((state) => state.statsOpen);
  const setStatsOpen = useGameStore((state) => state.setStatsOpen);
  const world = useGameStore((state) => state.world);
  const gameState = useGameStore((state) => state.gameState);
  const selectedNodeIds = useGameStore((state) => state.selectedNodeIds);

  if (!open || !world || !gameState) return null;

  const counts = getActiveDeviceCounts(world, gameState);
  const rows = getGlobalProductionRows(gameState);
  const totalNodes = world.resourceZoneNodes.length + Object.keys(gameState.buildingNodes).length;
  const buildingCount = Object.keys(gameState.buildingNodes).length;
  const connectionCount = gameState.connections.length;
  const selectedBuildingCount = selectedNodeIds.filter((id) => gameState.buildingNodes[id]).length;
  const inspectorOpen = selectedNodeIds.length === 1;

  return (
    <aside
      className={
        'stats-panel' +
        (inspectorOpen ? ' stats-panel--shifted' : '') +
        (selectedBuildingCount > 0 ? ' has-selection' : '')
      }
      aria-label="生产总览"
      role="dialog"
    >
      <div className="stats-panel__head">
        <div>
          <strong>生产总览</strong>
          <small>全局面板 · 最近 60 秒实际产量</small>
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label="关闭生产总览"
          title="关闭"
          onClick={() => setStatsOpen(false)}
        >
          <Icon icon={X} size={16} />
        </button>
      </div>
      <div className="stats-summary">
        <div className="stat stat--compact">
          <div className="stat__label">节点总数</div>
          <div className="stat__val mono">{totalNodes}</div>
        </div>
        <div className="stat stat--compact">
          <div className="stat__label">运行设备</div>
          <div className="stat__val mono">
            {counts.active}
            <span className="stat__unit"> / {buildingCount}</span>
          </div>
        </div>
        <div className="stat stat--compact">
          <div className="stat__label">连接数</div>
          <div className="stat__val mono">{connectionCount}</div>
        </div>
        <div className="stat stat--compact">
          <div className="stat__label">游戏时间</div>
          <div className="stat__val mono stat__val--small">{formatGameTicks(gameState.gameTick)}</div>
        </div>
      </div>
      <div className="stats-section-head">
        <span>每分钟各物品实际产量</span>
        <span className="muted tiny">滚动窗口</span>
      </div>
      <div className="stats-list">
        {rows.length === 0 ? (
          <div className="stats-empty">
            <strong>尚无产出数据</strong>
            <span>连接矿区、采矿机和加工设备并开始模拟后，这里会显示各物品的实际产量。</span>
          </div>
        ) : (
          rows.map((row) => (
            <div key={row.itemId} className="stats-row">
              <span className="item-box item-box--small">
                <ItemGlyph itemId={row.itemId} size={24} />
              </span>
              <span className="stats-row__name">{row.item.name}</span>
              <span className="stats-row__rate mono">
                {formatRate(row.rate.perMinute)}
                <small> /min</small>
              </span>
              <span className="stats-row__observed mono">
                {row.rate.observedSeconds < 60 ? '观察 ' + row.rate.observedSeconds + 's' : '近 60s'}
              </span>
            </div>
          ))
        )}
      </div>
      <div className="stats-panel__foot">
        <span>运行设备 {counts.active} 台</span>
        <span>建筑 {buildingCount} 个</span>
      </div>
    </aside>
  );
}
