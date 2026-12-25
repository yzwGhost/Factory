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

const EDGE_ORDER: readonly Position[] = [
  Position.Top,
  Position.Right,
  Position.Bottom,
  Position.Left,
];

interface PlacedPort {
  port: PortDef;
  edge: Position;
  index: number;
  count: number;
}

/**
 * Buildings expose their connection points on all four edges. Inputs and outputs
 * are interleaved, then assigned round-robin to top/right/bottom/left so the
 * number of ports on each edge differs by at most one. Within each edge the
 * ports are evenly spaced at (index + 1) / (count + 1) of the edge length.
 */
function layoutPortsAroundEdges(inputs: readonly PortDef[], outputs: readonly PortDef[]): PlacedPort[] {
  const interleaved: PortDef[] = [];
  let inputIndex = 0;
  let outputIndex = 0;
  while (inputIndex < inputs.length || outputIndex < outputs.length) {
    if (inputIndex < inputs.length) interleaved.push(inputs[inputIndex++]);
    if (outputIndex < outputs.length) interleaved.push(outputs[outputIndex++]);
  }
  const buckets = new Map<Position, PortDef[]>();
  for (const edge of EDGE_ORDER) buckets.set(edge, []);
  interleaved.forEach((port, index) => {
    const edge = EDGE_ORDER[index % EDGE_ORDER.length];
    buckets.get(edge)?.push(port);
  });
  const placed: PlacedPort[] = [];
  for (const edge of EDGE_ORDER) {
    const ports = buckets.get(edge) ?? [];
    ports.forEach((port, index) => {
      placed.push({ port, edge, index, count: ports.length });
    });
  }
  return placed;
}

function handleStyle(placed: PlacedPort): CSSProperties {
  const fraction = ((placed.index + 1) / (placed.count + 1)) * 100;
  if (placed.edge === Position.Top || placed.edge === Position.Bottom) {
    return { left: fraction + '%' };
  }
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
  const placedPorts = layoutPortsAroundEdges(inputs, outputs);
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

      {placedPorts.map((placed) => {
        const { port, edge } = placed;
        const isTarget = port.direction === 'target';
        return (
          <Handle
            key={port.direction + '-' + port.id}
            type={isTarget ? 'target' : 'source'}
            position={edge}
            id={port.id}
            data-port-id={port.id}
            data-port-dir={isTarget ? 'in' : 'out'}
            data-port-edge={edge}
            className={
              'factory-handle ' +
              (isTarget ? 'factory-handle--in' : 'factory-handle--out') +
              (port.generic ? ' factory-handle--generic' : '')
            }
            style={handleStyle(placed)}
            title={handleTitle(port)}
          />
        );
      })}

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
    </div>
  );
});
