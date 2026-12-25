import {
  getBuildingDef,
  getItemDef,
  getRecipeDef,
  getRecipesForBuilding,
  itemName,
} from './registry';
import {
  getBoundZone,
  getBoundZoneId,
  getResourceZone,
  isBuildingNode,
  isResourceZoneId,
} from './ports';
import {
  cloneGameState,
  createInitialBuildingNode,
  describeConnection,
  formatBuildingId,
  getBuildingInventoryLines,
  getNodeDisplayName,
  getRecipeForBuilding,
  nextIdOf,
  snapPosition,
} from './state';
import { validateConnection, type ConnectionErrorCode } from './graph';
import {
  type BuildingNode,
  type BuildingType,
  type ChangeConflict,
  type Connection,
  type GameState,
  type InventoryLine,
  type PlaySpeed,
  type RecipeDef,
  type RecipeInput,
  type Vec2,
  type WorldDefinition,
} from './types';

function unique<T>(values: readonly T[]): T[] {
  return [...new Set(values)];
}

function getActiveBatchRecipe(building: BuildingNode): RecipeDef | undefined {
  return building.batch ? getRecipeDef(building.batch.recipeId) : undefined;
}

function lostBatchInputs(building: BuildingNode): RecipeInput[] {
  const recipe = getActiveBatchRecipe(building);
  return recipe ? recipe.inputs.map((input) => ({ ...input })) : [];
}

function batchDuration(building: BuildingNode): number {
  const recipe = getActiveBatchRecipe(building);
  return recipe?.durationTicks ?? 0;
}

function inventoryLinesFromBuilding(building: BuildingNode): InventoryLine[] {
  return getBuildingInventoryLines(building);
}

function describeLostInputs(recipeId: string, inputs: readonly RecipeInput[]): string {
  const name = getRecipeDef(recipeId)?.name ?? recipeId;
  if (inputs.length === 0) return name;
  return name + '（' + inputs.map((input) => itemName(input.itemId) + ' ×' + input.qty).join('、') + '）';
}

export function addBuilding(
  state: GameState,
  type: BuildingType,
  position: Vec2,
): { state: GameState; building: BuildingNode } {
  if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) {
    throw new Error('建筑坐标必须是有限数值');
  }
  const next = cloneGameState(state);
  const sequence = nextIdOf(next);
  const id = formatBuildingId(type, sequence);
  const building = createInitialBuildingNode(id, type, position);
  next.buildingNodes[id] = building;
  next.nextId = sequence + 1;
  next.rollingStats.buildingOutput[id] = [];
  return { state: next, building };
}

export function moveBuilding(state: GameState, buildingId: string, position: Vec2): GameState {
  const building = state.buildingNodes[buildingId];
  if (!building) return state;
  if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) return state;
  const next = cloneGameState(state);
  next.buildingNodes[buildingId].position = snapPosition(position);
  return next;
}

export function setBuildingEnabled(state: GameState, buildingId: string, enabled: boolean): GameState {
  if (!state.buildingNodes[buildingId]) return state;
  const next = cloneGameState(state);
  next.buildingNodes[buildingId].enabled = enabled;
  return next;
}

export function setPlaySpeed(state: GameState, playSpeed: PlaySpeed): GameState {
  if (playSpeed !== 0 && playSpeed !== 1 && playSpeed !== 2) return state;
  if (state.playSpeed === playSpeed) return state;
  return { ...state, playSpeed };
}

export interface AddConnectionSuccess {
  ok: true;
  state: GameState;
  connection: Connection;
}

export interface AddConnectionFailure {
  ok: false;
  code: ConnectionErrorCode;
  message: string;
}

export function addConnection(
  world: WorldDefinition,
  state: GameState,
  pending: {
    sourceNodeId: string;
    sourcePortId: string;
    targetNodeId: string;
    targetPortId: string;
  },
): AddConnectionSuccess | AddConnectionFailure {
  const result = validateConnection(world, state, pending);
  if (!result.ok) return result;
  const next = cloneGameState(state);
  const sequence = nextIdOf(next);
  const connection: Connection = { id: 'E-' + String(sequence).padStart(4, '0'), ...result.connection };
  next.connections.push(connection);
  next.nextId = sequence + 1;
  next.rollingStats.edgeTransfers[connection.id] = [];
  return { ok: true, state: next, connection };
}

function removeEdgeStats(state: GameState, edgeIds: ReadonlySet<string>): void {
  for (const id of edgeIds) delete state.rollingStats.edgeTransfers[id];
}

function removeConnectionObjects(state: GameState, edgeIds: ReadonlySet<string>): Connection[] {
  const removed = state.connections.filter((connection) => edgeIds.has(connection.id));
  state.connections = state.connections.filter((connection) => !edgeIds.has(connection.id));
  removeEdgeStats(state, edgeIds);
  return removed;
}

function clearOrphanedDrillBuffers(world: WorldDefinition, state: GameState): void {
  for (const building of Object.values(state.buildingNodes)) {
    if (building.definitionId !== 'mining_drill') continue;
    const zoneId = getBoundZoneId(world, state, building.id);
    if (!zoneId) {
      building.outputBuffers = {};
      building.extractionRemainder = 0;
    }
  }
}

export function removeConnections(
  world: WorldDefinition,
  state: GameState,
  connectionIds: readonly string[],
): GameState {
  const removeIds = new Set(
    connectionIds.filter((id) => state.connections.some((connection) => connection.id === id)),
  );
  if (removeIds.size === 0) return state;
  const next = cloneGameState(state);
  removeConnectionObjects(next, removeIds);
  clearOrphanedDrillBuffers(world, next);
  return next;
}

export function getRecipeChangeConflict(
  world: WorldDefinition,
  state: GameState,
  buildingId: string,
  newRecipeId: string,
): ChangeConflict | null {
  const building = state.buildingNodes[buildingId];
  if (!building) throw new Error('建筑不存在');
  const def = getBuildingDef(building.definitionId);
  if (!def.recipeBuildingType) throw new Error('该建筑不能选择配方');
  const newRecipe = getRecipeDef(newRecipeId);
  if (!newRecipe || newRecipe.buildingType !== def.recipeBuildingType) {
    throw new Error('配方与建筑类型不匹配');
  }
  if (building.recipeId === newRecipeId) return null;

  const oldRecipe = getRecipeForBuilding(building);
  const inputIds = new Set(newRecipe.inputs.map((input) => input.itemId));
  const outputIds = new Set(newRecipe.outputs.map((output) => output.itemId));

  const removedConnectionIds: string[] = [];
  for (const connection of state.connections) {
    if (connection.targetNodeId === buildingId && !inputIds.has(connection.itemId)) {
      removedConnectionIds.push(connection.id);
    }
    if (connection.sourceNodeId === buildingId && !outputIds.has(connection.itemId)) {
      removedConnectionIds.push(connection.id);
    }
  }

  const discardedInventory: InventoryLine[] = [];
  if (building.definitionId === 'storage') {
    // Storage is handled by its own picker; recipe buildings never use shared storage.
  } else {
    const inputCapacity = def.inputBufferCapacity;
    const outputCapacity = def.outputBufferCapacity;
    for (const [itemId, qty] of Object.entries(building.inputBuffers)) {
      if (qty > 0 && !inputIds.has(itemId)) {
        discardedInventory.push({ itemId, qty, capacity: inputCapacity });
      }
    }
    for (const [itemId, qty] of Object.entries(building.outputBuffers)) {
      if (qty > 0 && !outputIds.has(itemId)) {
        discardedInventory.push({ itemId, qty, capacity: outputCapacity });
      }
    }
  }

  const lostInputs = lostBatchInputs(building);
  const cancelsBatch = building.batch
    ? {
        recipeId: building.batch.recipeId,
        progressTicks: building.batch.progressTicks,
        durationTicks: batchDuration(building),
        lostInputs,
      }
    : undefined;

  if (removedConnectionIds.length === 0 && discardedInventory.length === 0 && !building.batch) {
    return null;
  }

  const lines: string[] = [];
  if (oldRecipe && building.batch) {
    lines.push(
      '取消进行中的 ' + oldRecipe.name + ' 批次（' + building.batch.progressTicks + ' / ' + oldRecipe.durationTicks + ' 秒）',
    );
  }
  if (lostInputs.length > 0) lines.push('已投入批次原料将损失：' + describeLostInputs(building.batch?.recipeId ?? '', lostInputs));
  for (const connectionId of unique(removedConnectionIds)) {
    const connection = state.connections.find((c) => c.id === connectionId);
    if (connection) lines.push('移除连接：' + describeConnection(world, state, connection));
  }
  for (const line of discardedInventory) {
    lines.push('丢弃库存：' + itemName(line.itemId) + ' ×' + line.qty);
  }

  return {
    kind: 'recipe',
    title: '更换配方',
    message: '更换为「' + newRecipe.name + '」会移除不兼容连线并丢弃受影响库存，是否继续？',
    lines,
    connectionIds: unique(removedConnectionIds),
    discardedInventory,
    cancelsBatch,
    affectedNodeIds: unique([
      buildingId,
      ...removedConnectionIds.flatMap((id) => {
        const connection = state.connections.find((c) => c.id === id);
        return connection ? [connection.sourceNodeId, connection.targetNodeId] : [];
      }),
    ]),
  };
}

export function applyRecipeChange(
  state: GameState,
  buildingId: string,
  newRecipeId: string,
): GameState {
  const building = state.buildingNodes[buildingId];
  if (!building) return state;
  const def = getBuildingDef(building.definitionId);
  if (!def.recipeBuildingType) return state;
  const recipe = getRecipeDef(newRecipeId);
  if (!recipe || recipe.buildingType !== def.recipeBuildingType) return state;
  if (building.recipeId === newRecipeId) return state;

  const next = cloneGameState(state);
  const target = next.buildingNodes[buildingId];
  const inputIds = new Set(recipe.inputs.map((input) => input.itemId));
  const outputIds = new Set(recipe.outputs.map((output) => output.itemId));

  const removedEdgeIds = new Set<string>();
  next.connections = next.connections.filter((connection) => {
    const incompatibleIn =
      connection.targetNodeId === buildingId && !inputIds.has(connection.itemId);
    const incompatibleOut =
      connection.sourceNodeId === buildingId && !outputIds.has(connection.itemId);
    if (incompatibleIn || incompatibleOut) {
      removedEdgeIds.add(connection.id);
      return false;
    }
    return true;
  });
  removeEdgeStats(next, removedEdgeIds);

  const newInputBuffers: Record<string, number> = {};
  for (const input of recipe.inputs) {
    newInputBuffers[input.itemId] = target.inputBuffers[input.itemId] ?? 0;
  }
  const newOutputBuffers: Record<string, number> = {};
  for (const output of recipe.outputs) {
    newOutputBuffers[output.itemId] = target.outputBuffers[output.itemId] ?? 0;
  }
  target.inputBuffers = newInputBuffers;
  target.outputBuffers = newOutputBuffers;
  target.reservedOutput = {};
  target.batch = undefined;
  target.recipeId = newRecipeId;
  return next;
}

export function getStorageItemChangeConflict(
  world: WorldDefinition,
  state: GameState,
  buildingId: string,
  newItemId: string,
): ChangeConflict | null {
  const building = state.buildingNodes[buildingId];
  if (!building || building.definitionId !== 'storage') throw new Error('仓库不存在');
  if (!getItemDef(newItemId)) throw new Error('未知物品');
  if (building.selectedItemId === newItemId) return null;

  const removedConnectionIds: string[] = [];
  for (const connection of state.connections) {
    if (
      (connection.targetNodeId === buildingId || connection.sourceNodeId === buildingId) &&
      connection.itemId !== newItemId
    ) {
      removedConnectionIds.push(connection.id);
    }
  }
  const discardedInventory: InventoryLine[] = [];
  if ((building.sharedStorage ?? 0) > 0 && building.selectedItemId) {
    discardedInventory.push({
      itemId: building.selectedItemId,
      qty: building.sharedStorage ?? 0,
      capacity: getBuildingDef('storage').storageCapacity ?? 1000,
    });
  }
  if (removedConnectionIds.length === 0 && discardedInventory.length === 0) return null;

  const lines: string[] = [];
  for (const connectionId of unique(removedConnectionIds)) {
    const connection = state.connections.find((c) => c.id === connectionId);
    if (connection) lines.push('移除连接：' + describeConnection(world, state, connection));
  }
  for (const line of discardedInventory) {
    lines.push('丢弃库存：' + itemName(line.itemId) + ' ×' + line.qty);
  }
  return {
    kind: 'storage',
    title: '更换仓储物料',
    message:
      '将仓库物料更换为「' + itemName(newItemId) + '」会移除不兼容连线并丢弃现有库存，是否继续？',
    lines,
    connectionIds: unique(removedConnectionIds),
    discardedInventory,
    affectedNodeIds: unique([
      buildingId,
      ...removedConnectionIds.flatMap((id) => {
        const connection = state.connections.find((c) => c.id === id);
        return connection ? [connection.sourceNodeId, connection.targetNodeId] : [];
      }),
    ]),
  };
}

export function applyStorageItemChange(
  state: GameState,
  buildingId: string,
  newItemId: string,
): GameState {
  const building = state.buildingNodes[buildingId];
  if (!building || building.definitionId !== 'storage') return state;
  if (!getItemDef(newItemId)) return state;
  if (building.selectedItemId === newItemId) return state;
  const next = cloneGameState(state);
  const target = next.buildingNodes[buildingId];
  const removedEdgeIds = new Set<string>();
  next.connections = next.connections.filter((connection) => {
    if (
      (connection.targetNodeId === buildingId || connection.sourceNodeId === buildingId) &&
      connection.itemId !== newItemId
    ) {
      removedEdgeIds.add(connection.id);
      return false;
    }
    return true;
  });
  removeEdgeStats(next, removedEdgeIds);
  target.selectedItemId = newItemId;
  target.sharedStorage = 0;
  target.inputBuffers = {};
  target.outputBuffers = {};
  target.reservedOutput = {};
  target.batch = undefined;
  return next;
}

export function getMiningBindingConflict(
  world: WorldDefinition,
  state: GameState,
  drillId: string,
  newZoneId: string,
): ChangeConflict | null {
  const drill = state.buildingNodes[drillId];
  if (!drill || drill.definitionId !== 'mining_drill') throw new Error('采矿机不存在');
  const newZone = getResourceZone(world, newZoneId);
  if (!newZone) throw new Error('矿区不存在');
  const oldZone = getBoundZone(world, state, drillId);
  if (oldZone?.id === newZoneId) return null;

  const removedConnectionIds: string[] = [];
  for (const connection of state.connections) {
    if (connection.targetNodeId === drillId && isResourceZoneId(world, connection.sourceNodeId)) {
      removedConnectionIds.push(connection.id);
    }
  }
  const oldItemId = oldZone?.itemId;
  if (oldItemId !== newZone.itemId) {
    for (const connection of state.connections) {
      if (connection.sourceNodeId === drillId) removedConnectionIds.push(connection.id);
    }
  }

  const discardedInventory: InventoryLine[] = [];
  if (oldItemId !== newZone.itemId) {
    for (const [itemId, qty] of Object.entries(drill.outputBuffers)) {
      if (qty > 0) discardedInventory.push({ itemId, qty, capacity: getBuildingDef('mining_drill').outputBufferCapacity });
    }
  }

  const uniqueIds = unique(removedConnectionIds);
  if (uniqueIds.length === 0 && discardedInventory.length === 0) return null;

  const lines: string[] = [];
  if (oldZone) {
    lines.push('移除旧矿区绑定：' + getNodeDisplayName(world, state, oldZone.id));
  }
  for (const connectionId of uniqueIds) {
    if (connectionId === oldZoneBindingId(state, drillId, oldZone?.id)) continue;
    const connection = state.connections.find((c) => c.id === connectionId);
    if (connection) lines.push('移除连接：' + describeConnection(world, state, connection));
  }
  for (const line of discardedInventory) {
    lines.push('丢弃输出缓存：' + itemName(line.itemId) + ' ×' + line.qty);
  }
  return {
    kind: 'mining_binding',
    title: '更换矿区绑定',
    message:
      '将采矿机改绑到「' +
      getNodeDisplayName(world, state, newZoneId) +
      '」会移除原有绑定/不兼容连接并丢弃受影响库存，是否继续？',
    lines,
    connectionIds: uniqueIds,
    discardedInventory,
    affectedNodeIds: [drillId, ...uniqueIds.flatMap((id) => {
      const connection = state.connections.find((c) => c.id === id);
      return connection ? [connection.sourceNodeId, connection.targetNodeId] : [];
    })],
  };
}

function oldZoneBindingId(state: GameState, drillId: string | null, zoneId: string | undefined): string | undefined {
  if (!drillId || !zoneId) return undefined;
  return state.connections.find(
    (connection) => connection.targetNodeId === drillId && connection.sourceNodeId === zoneId,
  )?.id;
}

export function applyMiningBinding(
  world: WorldDefinition,
  state: GameState,
  drillId: string,
  newZoneId: string,
): GameState {
  const drill = state.buildingNodes[drillId];
  if (!drill || drill.definitionId !== 'mining_drill') throw new Error('采矿机不存在');
  const newZone = getResourceZone(world, newZoneId);
  if (!newZone) throw new Error('矿区不存在');
  const oldZone = getBoundZone(world, state, drillId);
  if (oldZone?.id === newZoneId) return state;

  const next = cloneGameState(state);
  const target = next.buildingNodes[drillId];
  const oldItemId = oldZone?.itemId;

  const removedEdgeIds = new Set<string>();
  next.connections = next.connections.filter((connection) => {
    const isOldBinding =
      connection.targetNodeId === drillId && isResourceZoneId(world, connection.sourceNodeId);
    const isIncompatibleOutgoing =
      oldItemId !== newZone.itemId &&
      connection.sourceNodeId === drillId &&
      connection.itemId !== newZone.itemId;
    if (isOldBinding || isIncompatibleOutgoing) {
      removedEdgeIds.add(connection.id);
      return false;
    }
    return true;
  });
  removeEdgeStats(next, removedEdgeIds);

  if (oldItemId !== newZone.itemId) {
    target.outputBuffers = {};
    target.reservedOutput = {};
    target.extractionRemainder = 0;
  }
  const sequence = nextIdOf(next);
  const connection: Connection = {
    id: 'E-' + String(sequence).padStart(4, '0'),
    sourceNodeId: newZone.id,
    sourcePortId: 'out',
    targetNodeId: drillId,
    targetPortId: 'in',
    itemId: newZone.itemId,
  };
  next.connections.push(connection);
  next.rollingStats.edgeTransfers[connection.id] = [];
  next.nextId = sequence + 1;
  return next;
}

export interface DeleteConflict extends ChangeConflict {}

export function getDeleteConflict(
  world: WorldDefinition,
  state: GameState,
  nodeIds: readonly string[],
  edgeIds: readonly string[],
): DeleteConflict | null {
  const removedBuildings = new Set(nodeIds.filter((id) => isBuildingNode(state, id)));
  const selectedEdges = new Set(
    edgeIds.filter((id) => state.connections.some((connection) => connection.id === id)),
  );
  const removedEdges = new Set<string>(selectedEdges);
  for (const connection of state.connections) {
    if (removedBuildings.has(connection.sourceNodeId) || removedBuildings.has(connection.targetNodeId)) {
      removedEdges.add(connection.id);
    }
  }
  if (removedBuildings.size === 0 && removedEdges.size === 0) return null;

  const forcedOrphanDrills = new Set<string>();
  for (const connection of state.connections) {
    if (!removedEdges.has(connection.id)) continue;
    if (
      isResourceZoneId(world, connection.sourceNodeId) &&
      !removedBuildings.has(connection.targetNodeId) &&
      state.buildingNodes[connection.targetNodeId]?.definitionId === 'mining_drill'
    ) {
      forcedOrphanDrills.add(connection.targetNodeId);
    }
  }

  const lines: string[] = [];
  const discardedInventory: InventoryLine[] = [];
  const affectedNodeIds = new Set<string>([...removedBuildings]);
  for (const buildingId of removedBuildings) {
    const building = state.buildingNodes[buildingId];
    if (!building) continue;
    lines.push('拆除建筑：' + getNodeDisplayName(world, state, buildingId));
    for (const line of inventoryLinesFromBuilding(building)) {
      discardedInventory.push(line);
      lines.push('丢弃库存：' + itemName(line.itemId) + ' ×' + line.qty);
    }
    if (building.batch) {
      const recipe = getActiveBatchRecipe(building);
      const lost = lostBatchInputs(building);
      lines.push('取消进行中的 ' + (recipe?.name ?? building.batch.recipeId) + ' 批次');
      if (lost.length > 0) lines.push('已投入批次原料将损失：' + describeLostInputs(building.batch.recipeId, lost));
    }
  }
  for (const drillId of forcedOrphanDrills) {
    const drill = state.buildingNodes[drillId];
    if (!drill) continue;
    affectedNodeIds.add(drillId);
    for (const [itemId, qty] of Object.entries(drill.outputBuffers)) {
      if (qty > 0) {
        discardedInventory.push({ itemId, qty, capacity: getBuildingDef('mining_drill').outputBufferCapacity });
        lines.push('解除矿区绑定并丢弃输出缓存：' + itemName(itemId) + ' ×' + qty);
      }
    }
  }
  for (const connection of state.connections) {
    if (!removedEdges.has(connection.id)) continue;
    affectedNodeIds.add(connection.sourceNodeId);
    affectedNodeIds.add(connection.targetNodeId);
  }
  const removedEdgeList = state.connections.filter((c) => removedEdges.has(c.id));
  if (removedEdgeList.length > 0) {
    for (const connection of removedEdgeList) {
      lines.push('移除连接：' + describeConnection(world, state, connection));
    }
  }
  if (removedBuildings.size > 0) lines.unshift('将拆除 ' + removedBuildings.size + ' 个建筑' + (removedEdgeList.length ? '，并移除 ' + removedEdgeList.length + ' 条连接' : ''));
  else lines.unshift('将删除 ' + removedEdgeList.length + ' 条连接');

  return {
    kind: 'delete',
    title: removedBuildings.size > 0 ? '确认拆除' : '确认删除连接',
    message:
      removedBuildings.size > 0
        ? '拆除后无法恢复，未转移库存和在制批次原料会丢失。是否继续？'
        : forcedOrphanDrills.size > 0
          ? '删除采矿机的矿区绑定会丢弃其输出缓存。是否继续？'
          : '删除后无法恢复。是否继续？',
    lines,
    connectionIds: [...removedEdges],
    discardedInventory,
    affectedNodeIds: [...affectedNodeIds],
  };
}

export function deleteBuildingsAndConnections(
  world: WorldDefinition,
  state: GameState,
  nodeIds: readonly string[],
  edgeIds: readonly string[],
): GameState {
  const removedBuildings = new Set(nodeIds.filter((id) => isBuildingNode(state, id)));
  const removedEdges = new Set(edgeIds.filter((id) => state.connections.some((c) => c.id === id)));
  for (const connection of state.connections) {
    if (removedBuildings.has(connection.sourceNodeId) || removedBuildings.has(connection.targetNodeId)) {
      removedEdges.add(connection.id);
    }
  }
  if (removedBuildings.size === 0 && removedEdges.size === 0) return state;

  const next = cloneGameState(state);
  next.connections = next.connections.filter((connection) => {
    if (removedEdges.has(connection.id)) {
      delete next.rollingStats.edgeTransfers[connection.id];
      return false;
    }
    return true;
  });
  for (const buildingId of removedBuildings) {
    delete next.buildingNodes[buildingId];
    delete next.rollingStats.buildingOutput[buildingId];
  }
  clearOrphanedDrillBuffers(world, next);
  return next;
}

export function ensureRecipeSelectionIsValid(
  buildingType: BuildingType,
  recipeId: string | undefined,
): boolean {
  if (!recipeId) return true;
  const def = getBuildingDef(buildingType);
  if (!def.recipeBuildingType) return false;
  return getRecipesForBuilding(def.recipeBuildingType).some((recipe) => recipe.id === recipeId);
}
