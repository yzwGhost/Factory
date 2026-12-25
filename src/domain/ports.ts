import type { BuildingNode, Connection, ResourceZoneNode, WorldDefinition, GameState } from './types';
import { getBuildingDef, getItemDef, getOreDef, getRecipeDef, itemName } from './registry';

export type PortDirection = 'source' | 'target';

export interface PortDef {
  id: string;
  direction: PortDirection;
  /** '*' is only used by an unbound mining drill input port. */
  itemId: string;
  label: string;
}

export function resourceZoneDisplayName(zone: Pick<ResourceZoneNode, 'itemId' | 'zoneIndex'>): string {
  const ore = getOreDef(zone.itemId);
  return (ore?.name ?? zone.itemId) + '区 ' + (zone.zoneIndex === 0 ? 'A' : 'B');
}

export const DRILL_INPUT_PORT = 'in';
export const DEFAULT_OUTPUT_PORT = 'out';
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
  return [
    ...recipe.inputs.map<PortDef>((input) => ({
      id: inputPortId(input.itemId),
      direction: 'target',
      itemId: input.itemId,
      label: itemName(input.itemId),
    })),
    ...recipe.outputs.map<PortDef>((output) => ({
      id: outputPortId(output.itemId),
      direction: 'source',
      itemId: output.itemId,
      label: itemName(output.itemId),
    })),
  ];
}

/**
 * Returns the current domain ports for a node. Ports are derived from recipe,
 * storage selection and mining binding, never persisted separately.
 */
export function getNodePortsFromConnections(
  world: WorldDefinition,
  state: Pick<GameState, 'buildingNodes'>,
  connections: readonly Connection[],
  nodeId: string,
): PortDef[] {
  const zone = getResourceZone(world, nodeId);
  if (zone) {
    return [
      {
        id: DEFAULT_OUTPUT_PORT,
        direction: 'source',
        itemId: zone.itemId,
        label: itemName(zone.itemId),
      },
    ];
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
      ports.push({
        id: DEFAULT_OUTPUT_PORT,
        direction: 'source',
        itemId: boundZone.itemId,
        label: itemName(boundZone.itemId),
      });
    }
    return ports;
  }

  if (def.recipeBuildingType) return recipePorts(building);

  if (building.definitionId === 'storage') {
    if (!building.selectedItemId) return [];
    return [
      {
        id: 'in',
        direction: 'target',
        itemId: building.selectedItemId,
        label: itemName(building.selectedItemId),
      },
      {
        id: 'out',
        direction: 'source',
        itemId: building.selectedItemId,
        label: itemName(building.selectedItemId),
      },
    ];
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

export function itemDefOrUndefined(itemId: string) {
  return getItemDef(itemId);
}
