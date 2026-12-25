import { memo, useEffect } from 'react';
import {
  Handle,
  Position,
  useUpdateNodeInternals,
  type NodeProps,
} from '@xyflow/react';
import { useGameStore } from '../../editor/gameStore';
import type { FactoryNode } from '../../editor/flowProjection';
import { getOreIconUrl } from '../../assets/assetMap';
import { resourceZoneDisplayName } from '../../domain/ports';
import { itemName } from '../../domain/registry';
import { deriveResourceZoneStatus } from '../../simulation/status';
import { AssetImage } from '../AssetImage';

export const ResourceNode = memo(function ResourceNode({ id, selected }: NodeProps<FactoryNode>) {
  const world = useGameStore((state) => state.world);
  const gameState = useGameStore((state) => state.gameState);
  const isReversed = useGameStore((state) =>
    state.gameState ? state.gameState.reversedNodeIds.includes(id) : false,
  );
  const updateNodeInternals = useUpdateNodeInternals();

  useEffect(() => {
    updateNodeInternals(id);
  }, [id, isReversed, updateNodeInternals]);

  const zone = world?.resourceZoneNodes.find((entry) => entry.id === id);
  if (!world || !gameState || !zone) return null;

  const status = deriveResourceZoneStatus(world, gameState, id);
  const displayName = resourceZoneDisplayName(zone);
  const iconUrl = getOreIconUrl(zone.itemId);
  const handlePosition = isReversed ? Position.Left : Position.Right;
  const handleEdge = isReversed ? 'left' : 'right';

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
      <Handle
        type="source"
        position={handlePosition}
        id="out"
        data-port-id="out"
        data-port-dir="out"
        data-port-edge={handleEdge}
        className="factory-handle factory-handle--out"
        style={{ top: '50%' }}
        title={itemName(zone.itemId) + ' 输出（可连接多台采矿机）'}
      />
    </div>
  );
});
