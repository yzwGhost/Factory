import { memo } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { useGameStore } from '../../editor/gameStore';
import type { FactoryNode } from '../../editor/flowProjection';
import { getOreIconUrl } from '../../assets/assetMap';
import { RESOURCE_OUTPUT_PORT_DEFS, resourceZoneDisplayName } from '../../domain/ports';
import { itemName } from '../../domain/registry';
import { deriveResourceZoneStatus } from '../../simulation/status';
import { AssetImage } from '../AssetImage';

const SIDE_POSITION: Record<string, Position> = {
  top: Position.Top,
  right: Position.Right,
  bottom: Position.Bottom,
  left: Position.Left,
};

export const ResourceNode = memo(function ResourceNode({ id, selected }: NodeProps<FactoryNode>) {
  const world = useGameStore((state) => state.world);
  const gameState = useGameStore((state) => state.gameState);
  const isReversed = useGameStore((state) =>
    state.gameState ? state.gameState.reversedNodeIds.includes(id) : false,
  );
  const toggleNodeDirection = useGameStore((state) => state.toggleNodeDirection);
  const zone = world?.resourceZoneNodes.find((entry) => entry.id === id);
  if (!world || !gameState || !zone) return null;

  const status = deriveResourceZoneStatus(world, gameState, id);
  const displayName = resourceZoneDisplayName(zone);
  const iconUrl = getOreIconUrl(zone.itemId);

  return (
    <div
      className={
        'factory-node resource-node factory-node--' +
        status.tone +
        (selected ? ' is-selected' : '')
      }
      data-node-id={id}
      data-node-kind="resource"
      data-reversed={isReversed ? 'true' : 'false'}
      title={displayName + ' · 供应上限 ' + zone.maxRatePerMinute + '/min · ' + status.label}
    >
      <span className="node-pill" data-tone={status.tone} aria-hidden="true" />
      <button
        type="button"
        className={'node-reverse-button nodrag' + (isReversed ? ' is-reversed' : '')}
        data-action="reverse"
        aria-label={isReversed ? '恢复默认方向' : '反转方向'}
        title={isReversed ? '恢复默认方向' : '反转方向'}
        onPointerDown={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          toggleNodeDirection(id);
        }}
      >
        <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true">
          <path d="M3 3v10l4.5-5L3 3zm10 0v10l-4.5-5L13 3z" fill="currentColor" />
        </svg>
      </button>
      <div className="node-icon-box">
        <AssetImage
          src={iconUrl}
          alt={displayName}
          width={70}
          height={70}
          className="node-icon"
          fallbackGlyph="◆"
        />
      </div>
      <div className="node-name">{displayName}</div>
      <div className="node-summary node-summary--mono">上限 {zone.maxRatePerMinute}/min</div>
      <div className={'node-status-text tone-text-' + status.tone}>{status.label}</div>
      {RESOURCE_OUTPUT_PORT_DEFS.map((port) => {
        const position = SIDE_POSITION[port.side];
        const style =
          port.side === 'top' || port.side === 'bottom'
            ? { left: '50%' }
            : { top: '50%' };
        return (
          <Handle
            key={port.id}
            type="source"
            position={position}
            id={port.id}
            data-port-id={port.id}
            data-port-dir="out"
            data-port-edge={port.side}
            className="factory-handle factory-handle--out"
            style={style}
            title={itemName(zone.itemId) + ' 输出（四向连接点）'}
          />
        );
      })}
    </div>
  );
});
