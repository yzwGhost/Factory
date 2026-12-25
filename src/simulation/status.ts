import {
  ALL_ITEMS,
  getBuildingDef,
  getItemDef,
  getRecipeDef,
} from '../domain/registry';
import {
  getBoundZone,
  getResourceZone,
  isResourceZoneId,
} from '../domain/ports';
import {
  getRecipeForBuilding,
  getZoneActualRate,
} from '../domain/state';
import type {
  BuildingNode,
  GameState,
  ItemDef,
  NodeStatus,
  WorldDefinition,
} from '../domain/types';

export interface RollingRate {
  perMinute: number;
  observedSeconds: number;
  totalInWindow: number;
}

export function rollingRate(history: readonly number[] | undefined): RollingRate {
  if (!history || history.length === 0) return { perMinute: 0, observedSeconds: 0, totalInWindow: 0 };
  const total = history.reduce((sum, value) => sum + value, 0);
  return {
    perMinute: (total / history.length) * 60,
    observedSeconds: history.length,
    totalInWindow: total,
  };
}

export function getItemActualRate(state: GameState, itemId: string): RollingRate {
  return rollingRate(state.rollingStats.itemProduction[itemId]);
}

export function getBuildingActualRate(state: GameState, buildingId: string): RollingRate {
  return rollingRate(state.rollingStats.buildingOutput[buildingId]);
}

export function getEdgeThroughput(state: GameState, edgeId: string): RollingRate {
  return rollingRate(state.rollingStats.edgeTransfers[edgeId]);
}

export function getTheoreticalRatesForBuilding(
  world: WorldDefinition,
  state: GameState,
  building: BuildingNode,
): Record<string, number> {
  if (building.definitionId === 'mining_drill') {
    const zone = getBoundZone(world, state, building.id);
    if (!zone) return {};
    return { [zone.itemId]: getBuildingDef('mining_drill').miningRatePerMinute ?? 0 };
  }
  if (building.definitionId === 'smelter' || building.definitionId === 'assembler') {
    const recipe = getRecipeForBuilding(building);
    if (!recipe) return {};
    const rates: Record<string, number> = {};
    for (const output of recipe.outputs) {
      rates[output.itemId] = (output.qty * 60) / recipe.durationTicks;
    }
    return rates;
  }
  return {};
}

function isOutputBlockedForNextBatch(building: BuildingNode): boolean {
  const recipe = getRecipeForBuilding(building);
  if (!recipe) return false;
  const capacity = getBuildingDef(building.definitionId).outputBufferCapacity;
  return recipe.outputs.some(
    (output) =>
      (building.outputBuffers[output.itemId] ?? 0) +
        (building.reservedOutput[output.itemId] ?? 0) +
        output.qty >
      capacity,
  );
}

function isMissingInputForNextBatch(building: BuildingNode): boolean {
  const recipe = getRecipeForBuilding(building);
  if (!recipe) return false;
  return recipe.inputs.some((input) => (building.inputBuffers[input.itemId] ?? 0) < input.qty);
}

/**
 * Derived UI status. It never depends on timers, animation state or viewport.
 */
export function deriveNodeStatus(
  world: WorldDefinition,
  state: GameState,
  buildingId: string,
): NodeStatus {
  const building = state.buildingNodes[buildingId];
  if (!building) return { code: 'idle', label: '未知', tone: 'idle', isWorking: false };
  if (!building.enabled) return { code: 'paused', label: '已暂停', tone: 'paused', isWorking: false };

  if (building.definitionId === 'mining_drill') {
    const zone = getBoundZone(world, state, buildingId);
    if (!zone) return { code: 'no_zone', label: '未连矿区', tone: 'warning', isWorking: false };
    const def = getBuildingDef('mining_drill');
    const stored = building.outputBuffers[zone.itemId] ?? 0;
    if (stored >= def.outputBufferCapacity) {
      return { code: 'blocked', label: '输出已满', tone: 'blocked', isWorking: false };
    }
    return { code: 'running', label: '运行中', tone: 'running', isWorking: true };
  }

  if (building.definitionId === 'smelter' || building.definitionId === 'assembler') {
    const recipe = getRecipeForBuilding(building);
    if (!recipe) return { code: 'no_recipe', label: '未选配方', tone: 'warning', isWorking: false };
    if (building.batch) return { code: 'running', label: '运行中', tone: 'running', isWorking: true };
    if (isOutputBlockedForNextBatch(building)) {
      return { code: 'blocked', label: '输出已满', tone: 'blocked', isWorking: false };
    }
    if (isMissingInputForNextBatch(building)) {
      return { code: 'waiting', label: '缺料', tone: 'warning', isWorking: false };
    }
    return { code: 'idle', label: '就绪', tone: 'running', isWorking: false };
  }

  if (building.definitionId === 'storage') {
    if (!building.selectedItemId) return { code: 'no_item', label: '未选物料', tone: 'warning', isWorking: false };
    const capacity = getBuildingDef('storage').storageCapacity ?? 0;
    if ((building.sharedStorage ?? 0) >= capacity) {
      return { code: 'blocked', label: '仓库已满', tone: 'blocked', isWorking: false };
    }
    return { code: 'running', label: '可接收', tone: 'running', isWorking: false };
  }

  return { code: 'idle', label: '待机', tone: 'idle', isWorking: false };
}

export interface ResourceZoneRuntimeStatus {
  code: 'running' | 'idle';
  label: string;
  tone: 'running' | 'idle';
  actualRatePerMinute: number;
  connectedDrills: number;
}

export function deriveResourceZoneStatus(
  world: WorldDefinition,
  state: GameState,
  zoneId: string,
): ResourceZoneRuntimeStatus {
  const zone = getResourceZone(world, zoneId);
  const connectedDrills = new Set(
    state.connections
      .filter(
        (connection) =>
          isResourceZoneId(world, connection.sourceNodeId) &&
          connection.sourceNodeId === zoneId &&
          state.buildingNodes[connection.targetNodeId]?.definitionId === 'mining_drill',
      )
      .map((connection) => connection.targetNodeId),
  ).size;
  const actualRatePerMinute = zone ? getZoneActualRate(state, world, zoneId) : 0;
  if (actualRatePerMinute > 0.01) {
    return {
      code: 'running',
      label: '供矿中',
      tone: 'running',
      actualRatePerMinute,
      connectedDrills,
    };
  }
  return {
    code: 'idle',
    label: connectedDrills > 0 ? '待开采' : '待连接',
    tone: 'idle',
    actualRatePerMinute,
    connectedDrills,
  };
}

export interface ItemRateRow {
  itemId: string;
  item: ItemDef;
  rate: RollingRate;
}

export function getGlobalProductionRows(state: GameState): ItemRateRow[] {
  const rows: ItemRateRow[] = [];
  let started = false;
  for (const item of ALL_ITEMS) {
    const rate = getItemActualRate(state, item.id);
    if (rate.observedSeconds === 0) continue;
    if (rate.totalInWindow > 0) started = true;
    if (started) rows.push({ itemId: item.id, item, rate });
  }
  return rows;
}

export function getActiveDeviceCounts(world: WorldDefinition, state: GameState): {
  active: number;
  totalBuildings: number;
} {
  let active = 0;
  let totalBuildings = 0;
  for (const buildingId of Object.keys(state.buildingNodes)) {
    totalBuildings += 1;
    if (deriveNodeStatus(world, state, buildingId).isWorking) active += 1;
  }
  return { active, totalBuildings };
}

export function getRecipeOutputsSummary(
  world: WorldDefinition,
  state: GameState,
  buildingId: string,
): string {
  const building = state.buildingNodes[buildingId];
  if (!building) return '';
  if (building.definitionId === 'mining_drill') {
    const zone = getBoundZone(world, state, buildingId);
    return zone ? (getItemDef(zone.itemId)?.name ?? zone.itemId) : '未绑定矿区';
  }
  if (building.definitionId === 'storage') {
    return building.selectedItemId
      ? (getItemDef(building.selectedItemId)?.name ?? building.selectedItemId)
      : '未选物料';
  }
  const recipe = getRecipeDef(building.recipeId);
  return recipe ? recipe.name : '未选配方';
}
