import { memo, useEffect, useMemo, type CSSProperties } from 'react';
import {
  Handle,
  Position,
  useUpdateNodeInternals,
  type NodeProps,
} from '@xyflow/react';
import { useGameStore } from '../../editor/gameStore';
import type { FactoryNode } from '../../editor/flowProjection';
import {
  getBuildingDef,
  itemName,
} from '../../domain/registry';
import {
  getBoundZone,
  getBoundZoneId,
  getNodePorts,
  type PortDef,
} from '../../domain/ports';
import {
  getRecipeForBuilding,
  getStorageUsed,
} from '../../domain/state';
import {
  deriveNodeStatus,
  getBuildingActualRate,
} from '../../simulation/status';
import type { BuildingNode as BuildingNodeState, WorldDefinition, GameState } from '../../domain/types';
import { BuildingSprite } from '../BuildingSprite';

function portTopStyle(index: number, count: number): CSSProperties {
  const fraction = ((index + 1) / (count + 1)) * 100;
  return { top: fraction + '%' };
}

function summaryText(world: WorldDefinition, state: GameState, building: BuildingNodeState): string {
  if (building.definitionId === 'mining_drill') {
    const zone = getBoundZone(world, state, building.id);
    if (!zone) return '未绑定矿区';
    const rate = getBuildingActualRate(state, building.id).perMinute;
    return itemName(zone.itemId) + ' · ' + rate.toFixed(1) + '/min';
  }
  if (building.definitionId === 'smelter' || building.definitionId === 'assembler') {
    const recipe = getRecipeForBuilding(building);
    if (!recipe) return '未选配方';
    const rate = getBuildingActualRate(state, building.id).perMinute;
    return recipe.name + ' · ' + rate.toFixed(1) + '/min';
  }
  const used = getStorageUsed(building);
  const capacity = getBuildingDef('storage').storageCapacity ?? 1000;
  const kinds = Object.values(building.sharedStorage ?? {}).filter((qty) => qty > 0).length;
  return kinds > 0 ? kinds + ' 种 · ' + used + '/' + capacity : '空仓库';
}

function handleTitle(port: PortDef): string {
  if (port.itemId === '*' && !port.generic) return '连接任意矿区以绑定矿种';
  return port.label + (port.direction === 'target' ? ' 输入' : ' 输出');
}

export const BuildingNode = memo(function BuildingNode({ id, selected }: NodeProps<FactoryNode>) {
  const world = useGameStore((state) => state.world);
  const gameState = useGameStore((state) => state.gameState);
  const building = useGameStore((state) => state.gameState?.buildingNodes[id]);
  const isReversed = useGameStore((state) =>
    state.gameState ? state.gameState.reversedNodeIds.includes(id) : false,
  );
  const toggleNodeDirection = useGameStore((state) => state.toggleNodeDirection);
  const boundZoneId = useGameStore((state) =>
    state.world && state.gameState ? getBoundZoneId(state.world, state.gameState, id) : undefined,
  );
  const updateNodeInternals = useUpdateNodeInternals();

  const ports: PortDef[] = useMemo(() => {
    if (!world || !gameState) return [];
    return getNodePorts(world, gameState, id);
    // Ports only change with recipe, mining binding or building type.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [world, building?.definitionId, building?.recipeId, boundZoneId]);

  const portsSignature = ports
    .map((port) => port.direction + ':' + port.id + ':' + port.itemId)
    .join('|');

  useEffect(() => {
    updateNodeInternals(id);
  }, [id, portsSignature, isReversed, updateNodeInternals]);

  if (!world || !gameState || !building) return null;

  const def = getBuildingDef(building.definitionId);
  const status = deriveNodeStatus(world, gameState, id);
  const summary = summaryText(world, gameState, building);
  const inputs = ports.filter((port) => port.direction === 'target');
  const outputs = ports.filter((port) => port.direction === 'source');
  const inputPosition = isReversed ? Position.Right : Position.Left;
  const outputPosition = isReversed ? Position.Left : Position.Right;
  const inputEdge = isReversed ? 'right' : 'left';
  const outputEdge = isReversed ? 'left' : 'right';
  const spriteWorking = status.isWorking && def.animated;

  return (
    <div
      className={
        'factory-node building-node factory-node--' +
        status.tone +
        (selected ? ' is-selected' : '') +
        (status.code === 'running' ? ' is-working' : '')
      }
      data-node-id={id}
      data-building-id={id}
      data-node-kind="building"
      data-status={status.code}
      data-reversed={isReversed ? 'true' : 'false'}
      title={def.name + ' ' + id + ' · ' + summary + ' · ' + status.label}
    >
      <span className="node-pill" data-tone={status.tone} aria-hidden="true" />
      <button
        type="button"
        className={'node-reverse-button nodrag' + (isReversed ? ' is-reversed' : '')}
        data-action="reverse"
        aria-label={isReversed ? '恢复默认方向' : '反转方向'}
        title={isReversed ? '恢复默认方向' : '反转方向（仅交换左右端口，不改变物流方向）'}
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

      {inputs.map((port, index) => (
        <Handle
          key={'in-' + port.id}
          type="target"
          position={inputPosition}
          id={port.id}
          data-port-id={port.id}
          data-port-dir="in"
          data-port-edge={inputEdge}
          className={
            'factory-handle factory-handle--in' + (port.generic ? ' factory-handle--generic' : '')
          }
          style={portTopStyle(index, inputs.length)}
          title={handleTitle(port)}
        />
      ))}

      <div className="node-icon-box">
        <BuildingSprite
          buildingType={building.definitionId}
          working={spriteWorking}
          size={72}
          label={def.name}
        />
      </div>
      <div className="node-name">{def.name}</div>
      <div className="node-summary">{summary}</div>
      <div className={'node-status-text tone-text-' + status.tone}>{status.label}</div>

      {outputs.map((port, index) => (
        <Handle
          key={'out-' + port.id}
          type="source"
          position={outputPosition}
          id={port.id}
          data-port-id={port.id}
          data-port-dir="out"
          data-port-edge={outputEdge}
          className={
            'factory-handle factory-handle--out' + (port.generic ? ' factory-handle--generic' : '')
          }
          style={portTopStyle(index, outputs.length)}
          title={handleTitle(port)}
        />
      ))}
    </div>
  );
});
