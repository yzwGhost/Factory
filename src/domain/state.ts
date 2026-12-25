import {
  ALL_ITEMS,
  BUILDING_ID_PREFIX,
  getBuildingDef,
  getItemDef,
  getRecipeDef,
  itemName,
} from './registry';
import {
  GENERATOR_VERSION,
  GRID_SIZE,
  SCHEMA_VERSION,
  type BuildingNode,
  type BuildingType,
  type Connection,
  type GameState,
  type InventoryLine,
  type RecipeDef,
  type RollingStats,
  type Vec2,
  type WorldDefinition,
} from './types';
import {
  getBoundZone,
  getNodePorts,
  getResourceZone,
  isResourceZoneId,
} from './ports';

export function snapToGrid(value: number, grid: number = GRID_SIZE): number {
  const snapped = Math.round(value / grid) * grid;
  return snapped === 0 ? 0 : snapped;
}

export function snapPosition(position: Vec2): Vec2 {
  return { x: snapToGrid(position.x), y: snapToGrid(position.y) };
}

export function createEmptyRollingStats(): RollingStats {
  const itemProduction: Record<string, number[]> = {};
  for (const item of ALL_ITEMS) itemProduction[item.id] = [];
  return { itemProduction, buildingOutput: {}, edgeTransfers: {} };
}

export function createInitialGameState(world: WorldDefinition): GameState {
  return {
    schemaVersion: SCHEMA_VERSION,
    worldId: world.worldId,
    layoutHash: world.layoutHash,
    gameTick: 0,
    playSpeed: 1,
    nextId: 1,
    buildingNodes: {},
    connections: [],
    reversedNodeIds: [],
    fairnessCursor: 0,
    rollingStats: createEmptyRollingStats(),
  };
}

export function nextIdOf(state: GameState): number {
  return Number.isInteger(state.nextId) && state.nextId > 0 ? state.nextId : 1;
}

export function formatBuildingId(type: BuildingType, sequence: number): string {
  return 'NF-' + BUILDING_ID_PREFIX[type] + '-' + String(sequence).padStart(3, '0');
}

export function formatConnectionId(sequence: number): string {
  return 'E-' + String(sequence).padStart(4, '0');
}

export function createInitialBuildingNode(
  id: string,
  type: BuildingType,
  position: Vec2,
): BuildingNode {
  const def = getBuildingDef(type);
  const node: BuildingNode = {
    id,
    definitionId: type,
    position: snapPosition(position),
    inputBuffers: {},
    outputBuffers: {},
    reservedOutput: {},
    extractionRemainder: 0,
    enabled: true,
  };
  if (def.id === 'storage') {
    node.sharedStorage = {};
  }
  return node;
}

function cloneBuilding(building: BuildingNode): BuildingNode {
  return {
    ...building,
    position: { ...building.position },
    inputBuffers: { ...building.inputBuffers },
    outputBuffers: { ...building.outputBuffers },
    reservedOutput: { ...building.reservedOutput },
    sharedStorage: building.sharedStorage ? { ...building.sharedStorage } : undefined,
    batch: building.batch ? { ...building.batch } : undefined,
  };
}

export function cloneGameState(state: GameState): GameState {
  const buildingNodes: Record<string, BuildingNode> = {};
  for (const [id, building] of Object.entries(state.buildingNodes)) {
    buildingNodes[id] = cloneBuilding(building);
  }
  const itemProduction: Record<string, number[]> = {};
  for (const [id, values] of Object.entries(state.rollingStats.itemProduction)) {
    itemProduction[id] = [...values];
  }
  const buildingOutput: Record<string, number[]> = {};
  for (const [id, values] of Object.entries(state.rollingStats.buildingOutput)) {
    buildingOutput[id] = [...values];
  }
  const edgeTransfers: Record<string, number[]> = {};
  for (const [id, values] of Object.entries(state.rollingStats.edgeTransfers)) {
    edgeTransfers[id] = [...values];
  }
  return {
    ...state,
    buildingNodes,
    connections: state.connections.map((connection) => ({ ...connection })),
    reversedNodeIds: [...state.reversedNodeIds],
    rollingStats: {
      itemProduction,
      buildingOutput,
      edgeTransfers,
    },
  };
}

export function isNodeReversed(state: Pick<GameState, 'reversedNodeIds'>, nodeId: string): boolean {
  return state.reversedNodeIds.includes(nodeId);
}

export function getRecipeForBuilding(building: BuildingNode): RecipeDef | undefined {
  const def = getBuildingDef(building.definitionId);
  const recipe = getRecipeDef(building.recipeId);
  if (!def.recipeBuildingType || !recipe) return undefined;
  if (recipe.buildingType !== def.recipeBuildingType) return undefined;
  return recipe;
}

export function getInputCapacity(type: BuildingType): number {
  return getBuildingDef(type).inputBufferCapacity;
}

export function getOutputCapacity(type: BuildingType): number {
  return getBuildingDef(type).outputBufferCapacity;
}

export function getStorageCapacity(type: BuildingType): number {
  return getBuildingDef(type).storageCapacity ?? 0;
}

export function getStorageItems(building: BuildingNode): Record<string, number> {
  return building.definitionId === 'storage' ? (building.sharedStorage ?? {}) : {};
}

export function getStorageUsed(building: BuildingNode): number {
  if (building.definitionId !== 'storage') return 0;
  return Object.values(building.sharedStorage ?? {}).reduce((sum, qty) => sum + qty, 0);
}

export function getStorageFree(building: BuildingNode): number {
  if (building.definitionId !== 'storage') return 0;
  return Math.max(0, getStorageCapacity('storage') - getStorageUsed(building));
}

export function getBuildingInventoryLines(building: BuildingNode): InventoryLine[] {
  const lines: InventoryLine[] = [];
  if (building.definitionId === 'storage') {
    for (const [itemId, qty] of Object.entries(building.sharedStorage ?? {})) {
      if (qty > 0) lines.push({ itemId, qty });
    }
    return lines;
  }
  const inputCapacity = getInputCapacity(building.definitionId);
  for (const [itemId, qty] of Object.entries(building.inputBuffers)) {
    if (qty > 0) lines.push({ itemId, qty, capacity: inputCapacity });
  }
  const outputCapacity = getOutputCapacity(building.definitionId);
  for (const [itemId, qty] of Object.entries(building.outputBuffers)) {
    if (qty > 0) lines.push({ itemId, qty, capacity: outputCapacity });
  }
  return lines;
}

export function getNodeDisplayName(world: WorldDefinition, state: GameState, nodeId: string): string {
  const zone = getResourceZone(world, nodeId);
  if (zone) {
    const item = getItemDef(zone.itemId);
    return (item?.name ?? zone.itemId) + '区 ' + (zone.zoneIndex === 0 ? 'A' : 'B');
  }
  const building = state.buildingNodes[nodeId];
  if (!building) return nodeId;
  return getBuildingDef(building.definitionId).name + ' ' + building.id;
}

export function describeItemQty(itemId: string, qty: number): string {
  return itemName(itemId) + ' ×' + qty;
}

export function describeConnection(
  world: WorldDefinition,
  state: GameState,
  connection: Connection,
): string {
  const source = getNodeDisplayName(world, state, connection.sourceNodeId);
  const target = getNodeDisplayName(world, state, connection.targetNodeId);
  return source + ' → ' + target + '（' + itemName(connection.itemId) + '）';
}

export function describeInventoryLines(lines: readonly InventoryLine[]): string[] {
  return lines.map((line) => itemName(line.itemId) + ' ×' + line.qty);
}

export function getZoneActualRate(state: GameState, world: WorldDefinition, zoneId: string): number {
  const drills = state.connections
    .filter(
      (connection) =>
        isResourceZoneId(world, connection.sourceNodeId) &&
        connection.sourceNodeId === zoneId &&
        connection.targetPortId === 'in',
    )
    .map((connection) => connection.targetNodeId);
  let total = 0;
  for (const drillId of new Set(drills)) {
    const building = state.buildingNodes[drillId];
    if (!building) continue;
    const history = state.rollingStats.buildingOutput[drillId] ?? [];
    if (history.length === 0) continue;
    const sum = history.reduce((a, b) => a + b, 0);
    total += (sum / history.length) * 60;
  }
  return total;
}

export function getBoundZoneForDrill(world: WorldDefinition, state: GameState, drillId: string) {
  return getBoundZone(world, state, drillId);
}

export function getPortsForUi(world: WorldDefinition, state: GameState, nodeId: string) {
  return getNodePorts(world, state, nodeId);
}

export function generatorVersionLabel(): string {
  return GENERATOR_VERSION;
}
