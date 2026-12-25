import { useGameStore } from '../editor/gameStore';
import { getBuildingDef } from '../domain/registry';
import { getBuildingToolbarIcon } from '../assets/assetMap';
import type { BuildingType } from '../domain/types';
import { AssetImage } from './AssetImage';

const TOOL_ORDER: readonly BuildingType[] = [
  'mining_drill',
  'smelter',
  'assembler',
  'storage',
];

export function Toolbar() {
  const buildTool = useGameStore((state) => state.buildTool);
  const setBuildTool = useGameStore((state) => state.setBuildTool);
  const statsOpen = useGameStore((state) => state.statsOpen);
  const toggleStats = useGameStore((state) => state.toggleStats);

  return (
    <aside className="palette" aria-label="建筑工具栏">
      <div className="palette__title">建筑</div>
      {TOOL_ORDER.map((type, index) => {
        const def = getBuildingDef(type);
        const icon = getBuildingToolbarIcon(type);
        const active = buildTool === type;
        return (
          <button
            key={type}
            type="button"
            className={'palette__item' + (active ? ' is-active' : '')}
            draggable
            aria-pressed={active}
            title={def.name + '（快捷键 ' + (index + 1) + '）· 点击或拖放到画布'}
            onClick={() => setBuildTool(active ? null : type)}
            onDragStart={(event) => {
              event.dataTransfer.setData('application/x-node-factory-building', type);
              event.dataTransfer.setData('text/plain', type);
              event.dataTransfer.effectAllowed = 'copy';
            }}
          >
            <AssetImage
              src={icon}
              alt={def.name}
              width={45}
              height={45}
              className="palette__icon"
              fallbackGlyph="▣"
            />
            <span className="palette__label">{def.name}</span>
            <span className="key-badge palette__key" aria-hidden="true">
              {index + 1}
            </span>
          </button>
        );
      })}
      <div className="palette__divider" />
      <button
        type="button"
        className={'palette__extra' + (buildTool === null ? ' is-active' : '')}
        title="选择模式（Esc 退出建造）"
        onClick={() => setBuildTool(null)}
      >
        <span className="palette__glyph" aria-hidden="true">
          ↖
        </span>
        <span>选择</span>
      </button>
      <button
        type="button"
        className={'palette__extra' + (statsOpen ? ' is-active' : '')}
        title="生产统计"
        aria-pressed={statsOpen}
        onClick={toggleStats}
      >
        <span className="palette__glyph" aria-hidden="true">
          ▤
        </span>
        <span>统计</span>
      </button>
    </aside>
  );
}
