import type { BuildingNode, Connection, ResourceZoneNode, WorldDefinition, GameState } from './types';
import {
  DRILL_OUTPUT_PORTS,
  RECIPE_INPUT_PORTS_PER_ITEM,
  RECIPE_OUTPUT_PORTS_PER_ITEM,
  STORAGE_INPUT_PORTS,
  STORAGE_OUTPUT_PORTS,
} from './types';
import { getBuildingDef, getItemDef, getOreDef, getRecipeDef, itemName } from './registry';

export type PortDirection = 'source' | 'target';

export interface PortDef {
  id: string;
  direction: PortDirection;
  /** '*' marks either an unbound drill input or a generic mixed-warehouse port. */
  itemId: string;
  label: string;
  /** True only for mixed-warehouse generic input/output ports. */
  generic?: boolean;
}

export function resourceZoneDisplayName(zone: Pick<ResourceZoneNode, 'itemId' | 'zoneIndex'>): string {
  const ore = getOreDef(zone.itemId);
  return (ore?.name ?? zone.itemId) + '区 ' + (zone.zoneIndex === 0 ? 'A' : 'B');
}

export const DRILL_INPUT_PORT = 'in';
export const DEFAULT_OUTPUT_PORT = 'out';

/** Resource zones expose one ore output point on every side of the node. */
export const RESOURCE_OUTPUT_PORT_DEFS = [
  { id: 'out:top', side: 'top' },
  { id: DEFAULT_OUTPUT_PORT, side: 'right' },
  { id: 'out:bottom', side: 'bottom' },
  { id: 'out:left', side: 'left' },
] as const;
export const INPUT_PORT_PREFIX = 'in:';
export const OUTPUT_PORT_PREFIX = 'out:';

export function inputPortId(itemId: string): string {
  return INPUT_PORT_PREFIX + itemId;
}

export function outputPortId(itemId: string): string {
  return OUTPUT_PORT_PREFIX + itemId;
}

export function isResourceZoneId(world: WorldDefinition, nodeId: string): boolean {
  return world.resourceZoneNodes.some((zone) => zone.id === nodeId);
}

export function getResourceZone(world: WorldDefinition, nodeId: string): ResourceZoneNode | undefined {
  return world.resourceZoneNodes.find((zone) => zone.id === nodeId);
}

export function isBuildingNode(state: GameState, nodeId: string): boolean {
  return Object.prototype.hasOwnProperty.call(state.buildingNodes, nodeId);
}

export function isConnectionFromResource(
  world: WorldDefinition,
  connection: Pick<Connection, 'sourceNodeId'>,
): boolean {
  return isResourceZoneId(world, connection.sourceNodeId);
}

export function getBoundZoneIdFromConnections(
  world: WorldDefinition,
  connections: readonly Connection[],
  drillId: string,
): string | undefined {
  const binding = connections.find(
    (connection) =>
      connection.targetNodeId === drillId &&
      connection.targetPortId === DRILL_INPUT_PORT &&
      isResourceZoneId(world, connection.sourceNodeId),
  );
  return binding?.sourceNodeId;
}

export function getBoundZoneId(
  world: WorldDefinition,
  state: GameState,
  drillId: string,
): string | undefined {
  return getBoundZoneIdFromConnections(world, state.connections, drillId);
}

export function getBoundZone(
  world: WorldDefinition,
  state: GameState,
  drillId: string,
): ResourceZoneNode | undefined {
  const zoneId = getBoundZoneId(world, state, drillId);
  return zoneId ? getResourceZone(world, zoneId) : undefined;
}

function recipePorts(building: BuildingNode): PortDef[] {
  const def = getBuildingDef(building.definitionId);
  if (!def.recipeBuildingType) return [];
  const recipe = getRecipeDef(building.recipeId);
  if (!recipe || recipe.buildingType !== def.recipeBuildingType) return [];

  const ports: PortDef[] = [];
  for (const input of recipe.inputs) {
    for (let slot = 0; slot < RECIPE_INPUT_PORTS_PER_ITEM; slot++) {
      ports.push({
        id: slot === 0 ? inputPortId(input.itemId) : inputPortId(input.itemId) + ':' + (slot + 1),
        direction: 'target',
        itemId: input.itemId,
        label: itemName(input.itemId) + ' ' + (slot + 1),
      });
    }
  }
  for (const output of recipe.outputs) {
    for (let slot = 0; slot < RECIPE_OUTPUT_PORTS_PER_ITEM; slot++) {
      ports.push({
        id: slot === 0 ? outputPortId(output.itemId) : outputPortId(output.itemId) + ':' + (slot + 1),
        direction: 'source',
        itemId: output.itemId,
        label: itemName(output.itemId) + ' ' + (slot + 1),
      });
    }
  }
  return ports;
}

/**
 * Returns the current domain ports for a node. Ports are derived from recipe,
 * mining binding or warehouse type, never persisted separately.
 */
export function getNodePortsFromConnections(
  world: WorldDefinition,
  state: Pick<GameState, 'buildingNodes'>,
  connections: readonly Connection[],
  nodeId: string,
): PortDef[] {
  const zone = getResourceZone(world, nodeId);
  if (zone) {
    const sideLabel: Record<string, string> = {
      top: '上',
      right: '右',
      bottom: '下',
      left: '左',
    };
    return RESOURCE_OUTPUT_PORT_DEFS.map((port) => ({
      id: port.id,
      direction: 'source' as const,
      itemId: zone.itemId,
      label: itemName(zone.itemId) + ' 输出（' + sideLabel[port.side] + '）',
    }));
  }

  const building = state.buildingNodes[nodeId];
  if (!building) return [];
  const def = getBuildingDef(building.definitionId);

  if (building.definitionId === 'mining_drill') {
    const boundZoneId = getBoundZoneIdFromConnections(world, connections, building.id);
    const boundZone = boundZoneId ? getResourceZone(world, boundZoneId) : undefined;
    const ports: PortDef[] = [
      {
        id: DRILL_INPUT_PORT,
        direction: 'target',
        itemId: boundZone?.itemId ?? '*',
        label: boundZone ? itemName(boundZone.itemId) : '连接矿区',
      },
    ];
    if (boundZone) {
      for (let slot = 0; slot < DRILL_OUTPUT_PORTS; slot++) {
        ports.push({
          id: slot === 0 ? DEFAULT_OUTPUT_PORT : 'out:' + (slot + 1),
          direction: 'source',
          itemId: boundZone.itemId,
          label: itemName(boundZone.itemId) + ' ' + (slot + 1),
        });
      }
    }
    return ports;
  }

  if (def.recipeBuildingType) return recipePorts(building);

  if (building.definitionId === 'storage') {
    const ports: PortDef[] = [];
    for (let slot = 0; slot < STORAGE_INPUT_PORTS; slot++) {
      ports.push({
        id: slot === 0 ? 'in' : 'in:' + (slot + 1),
        direction: 'target',
        itemId: '*',
        label: '通用 ' + (slot + 1),
        generic: true,
      });
    }
    for (let slot = 0; slot < STORAGE_OUTPUT_PORTS; slot++) {
      ports.push({
        id: slot === 0 ? 'out' : 'out:' + (slot + 1),
        direction: 'source',
        itemId: '*',
        label: '通用 ' + (slot + 1),
        generic: true,
      });
    }
    return ports;
  }

  return [];
}

export function getNodePorts(world: WorldDefinition, state: GameState, nodeId: string): PortDef[] {
  return getNodePortsFromConnections(world, state, state.connections, nodeId);
}

export function getPort(
  world: WorldDefinition,
  state: GameState,
  nodeId: string,
  portId: string,
): PortDef | undefined {
  return getNodePorts(world, state, nodeId).find((port) => port.id === portId);
}

export function getBuildingInputPorts(world: WorldDefinition, state: GameState, nodeId: string): PortDef[] {
  return getNodePorts(world, state, nodeId).filter((port) => port.direction === 'target');
}

export function getBuildingOutputPorts(world: WorldDefinition, state: GameState, nodeId: string): PortDef[] {
  return getNodePorts(world, state, nodeId).filter((port) => port.direction === 'source');
}

/**
 * Resolves the carried item for an ordinary (non resource->drill) connection.
 * Generic warehouse outputs/inputs use '*' and adapt to the other side:
 * warehouse -> recipe input carries the recipe item; recipe output -> warehouse
 * carries the recipe output; warehouse -> warehouse carries mixed items ('*').
 */
export function matchOrdinaryPortItems(
  sourcePort: PortDef,
  targetPort: PortDef,
): { ok: true; itemId: string } | { ok: false } {
  if (sourcePort.direction !== 'source' || targetPort.direction !== 'target') return { ok: false };
  if (sourcePort.generic && targetPort.generic) return { ok: true, itemId: '*' };
  if (sourcePort.generic) {
    return targetPort.itemId === '*' ? { ok: false } : { ok: true, itemId: targetPort.itemId };
  }
  if (targetPort.generic) {
    return sourcePort.itemId === '*' ? { ok: false } : { ok: true, itemId: sourcePort.itemId };
  }
  if (sourcePort.itemId === '*' || targetPort.itemId === '*') return { ok: false };
  return sourcePort.itemId === targetPort.itemId
    ? { ok: true, itemId: sourcePort.itemId }
    : { ok: false };
}

export function itemDefOrUndefined(itemId: string) {
  return getItemDef(itemId);
}
