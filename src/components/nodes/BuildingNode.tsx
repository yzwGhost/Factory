import { memo, useEffect, useMemo } from 'react';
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

function handleTop(count: number, index: number): number {
  if (count <= 1) return 42;
  const spacing = count > 3 ? 14 : 18;
  const start = 42 - ((count - 1) * spacing) / 2;
  return start + index * spacing;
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
  }, [id, portsSignature, updateNodeInternals]);

  if (!world || !gameState || !building) return null;

  const def = getBuildingDef(building.definitionId);
  const status = deriveNodeStatus(world, gameState, id);
  const summary = summaryText(world, gameState, building);
  const inputs = ports.filter((port) => port.direction === 'target');
  const outputs = ports.filter((port) => port.direction === 'source');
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
      title={def.name + ' ' + id + ' · ' + summary + ' · ' + status.label}
    >
      <span className="node-pill" data-tone={status.tone} aria-hidden="true" />

      {inputs.map((port, index) => (
        <Handle
          key={'in-' + port.id}
          type="target"
          position={Position.Left}
          id={port.id}
          data-port-id={port.id}
          data-port-dir="in"
          className={
            'factory-handle factory-handle--in' + (port.generic ? ' factory-handle--generic' : '')
          }
          style={{ top: handleTop(inputs.length, index) }}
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
          position={Position.Right}
          id={port.id}
          data-port-id={port.id}
          data-port-dir="out"
          className={
            'factory-handle factory-handle--out' + (port.generic ? ' factory-handle--generic' : '')
          }
          style={{ top: handleTop(outputs.length, index) }}
          title={handleTitle(port)}
        />
      ))}
    </div>
  );
});
