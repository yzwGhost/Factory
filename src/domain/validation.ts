import {
  ALL_ITEMS,
  BUILDINGS_BY_ID,
  ITEMS_BY_ID,
  ORE_DEFINITIONS,
  RECIPES_BY_ID,
  getBuildingDef,
  getItemDef,
  getRecipesForBuilding,
  getRecipeDef,
  itemName,
  totalResourceZones,
  totalVirtualDeposits,
} from './registry';
import { validateConnectionGraph } from './graph';
import { getBoundZoneId } from './ports';
import {
  ALL_BUILDING_TYPES,
  isBuildingType,
  isPlaySpeed,
  isRecord,
} from './validationUtils';
import {
  GENERATOR_VERSION,
  GRID_SIZE,
  SCHEMA_VERSION,
  type BatchState,
  type BuildingNode,
  type BuildingType,
  type Connection,
  type GameState,
  type PlaySpeed,
  type RecipeDef,
  type ResourceZoneNode,
  type RollingStats,
  type WorldDefinition,
} from './types';
import { verifyLayoutHash } from './world';

const MAX_BUILDINGS = 2000;
const MAX_CONNECTIONS = 5000;
const WINDOW = 60;
const BUILDING_ID_PATTERN = /^NF-(MIN|SML|ASM|STO)-(\d{3,})$/;
const CONNECTION_ID_PATTERN = /^E-(\d{4,})$/;

class SnapshotError extends Error {}

function fail(message: string): never {
  throw new SnapshotError(message);
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) fail(message);
}

function readRequiredString(record: Record<string, unknown>, key: string, path: string): string {
  const value = record[key];
  assert(typeof value === 'string' && value.length > 0 && value.length <= 200, path + '.' + key + ' 必须是非空字符串');
  return value;
}

function readOptionalString(record: Record<string, unknown>, key: string, path: string): string | undefined {
  const value = record[key];
  if (value === undefined || value === null) return undefined;
  assert(typeof value === 'string' && value.length > 0 && value.length <= 200, path + '.' + key + ' 必须是字符串');
  return value;
}

function readFiniteNumber(record: Record<string, unknown>, key: string, path: string): number {
  const value = record[key];
  assert(typeof value === 'number' && Number.isFinite(value), path + '.' + key + ' 必须是有限数值');
  return value;
}

function readInteger(record: Record<string, unknown>, key: string, path: string, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  const value = record[key];
  assert(typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max, path + '.' + key + ' 必须是 ' + min + '–' + max + ' 的整数');
  return value;
}

function validateWorld(world: WorldDefinition): void {
  assert(world && typeof world === 'object', '世界定义缺失');
  assert(typeof world.worldId === 'string' && world.worldId.length > 0, '世界 ID 无效');
  assert(typeof world.seed === 'string' && world.seed.length > 0, '世界种子无效');
  assert(typeof world.layoutHash === 'string' && /^[0-9a-f]{64}$/.test(world.layoutHash), '地图布局哈希无效');
  assert(Array.isArray(world.resourceZoneNodes), '地图矿区列表无效');
  assert(world.resourceZoneNodes.length === totalResourceZones(), '地图矿区数量不符合 V1 规则');
  const zoneIds = new Set<string>();
  const slots = new Set<number>();
  let depositTotal = 0;
  for (const zone of world.resourceZoneNodes) {
    assert(zone && typeof zone === 'object', '矿区节点无效');
    assert(!zoneIds.has(zone.id), '矿区 ID 重复');
    zoneIds.add(zone.id);
    assert(!slots.has(zone.slotIndex), '矿区槽位重复');
    slots.add(zone.slotIndex);
    const ore = ORE_DEFINITIONS.find((item) => item.id === zone.itemId);
    assert(!!ore, '未知矿区矿种');
    assert(zone.zoneIndex >= 0 && zone.zoneIndex < ore.zonesPerResource, '矿区 zoneIndex 超出范围');
    assert(zone.depositCount >= 1 && Number.isInteger(zone.depositCount), '虚拟矿脉数量无效');
    assert(zone.perDepositMaxRatePerMinute === ore.perDepositMaxRatePerMinute, '单矿脉供应率与注册表不一致');
    assert(zone.maxRatePerMinute === zone.depositCount * zone.perDepositMaxRatePerMinute, '矿区合计供应率不一致');
    assert(zone.position && Number.isFinite(zone.position.x) && Number.isFinite(zone.position.y), '矿区坐标无效');
    depositTotal += zone.depositCount;
  }
  assert(depositTotal === totalVirtualDeposits(), '虚拟矿脉总数不符合 V1 规则');
  assert(verifyLayoutHash(world), '地图布局哈希校验失败');
  assert(world.generatorVersion === GENERATOR_VERSION, '不支持的地图生成器版本');
}

export type SnapshotValidationResult =
  | { ok: true; state: GameState }
  | { ok: false; error: string };

function validateBuffers(
  raw: unknown,
  path: string,
  allowedKeys: ReadonlySet<string> | null,
  capacity: number,
): Record<string, number> {
  if (raw === undefined || raw === null) return {};
  assert(isRecord(raw), path + ' 必须是对象');
  const result: Record<string, number> = {};
  for (const [itemId, value] of Object.entries(raw)) {
    assert(ITEMS_BY_ID.has(itemId), path + ' 包含未知物品 ' + itemId);
    if (allowedKeys) assert(allowedKeys.has(itemId), path + ' 包含当前配方不使用的物品 ' + itemId);
    assert(typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= capacity, path + '.' + itemId + ' 超出容量或不是整数');
    result[itemId] = value;
  }
  return result;
}

function parseBuilding(raw: unknown, key: string): BuildingNode {
  const path = 'buildingNodes.' + key;
  assert(isRecord(raw), path + ' 必须是对象');
  const id = readRequiredString(raw, 'id', path);
  assert(id === key, path + '.id 必须与键名一致');
  const idMatch = BUILDING_ID_PATTERN.exec(id);
  assert(!!idMatch, path + '.id 格式不符合规则');
  const definitionId = readRequiredString(raw, 'definitionId', path);
  assert(isBuildingType(definitionId), path + '.definitionId 未知建筑类型');
  const def = getBuildingDef(definitionId);
  assert(
    idMatch[1] === { mining_drill: 'MIN', smelter: 'SML', assembler: 'ASM', storage: 'STO' }[definitionId],
    path + '.id 前缀与建筑类型不匹配',
  );

  const rawPos = raw.position;
  assert(isRecord(rawPos), path + '.position 必须是对象');
  const x = readFiniteNumber(rawPos, 'x', path + '.position');
  const y = readFiniteNumber(rawPos, 'y', path + '.position');
  assert(Math.abs(x) <= 1e9 && Math.abs(y) <= 1e9, path + '.position 超出允许范围');
  assert(x % GRID_SIZE === 0 && y % GRID_SIZE === 0, path + '.position 未对齐 20×20 网格');

  assert(typeof raw.enabled === 'boolean', path + '.enabled 必须是布尔值');
  const enabled = raw.enabled as boolean;
  const extractionRemainder = readInteger(raw, 'extractionRemainder', path, 0, 59);
  if (definitionId !== 'mining_drill') {
    assert(extractionRemainder === 0, path + '.extractionRemainder 只能用于采矿机');
  }

  const recipeId = readOptionalString(raw, 'recipeId', path);
  assert(raw.selectedItemId === undefined, path + '.selectedItemId 已移除；仓库现在支持混合存储');

  let recipe: RecipeDef | undefined;
  if (recipeId !== undefined) {
    assert(def.recipeBuildingType, path + ' 不支持配方');
    recipe = getRecipeDef(recipeId);
    assert(!!recipe && recipe.buildingType === def.recipeBuildingType, path + '.recipeId 无效');
  }

  const allowedInputs = recipe ? new Set(recipe.inputs.map((i) => i.itemId)) : null;
  const allowedOutputs = recipe ? new Set(recipe.outputs.map((o) => o.itemId)) : null;

  let inputBuffers = validateBuffers(raw.inputBuffers, path + '.inputBuffers', allowedInputs, def.inputBufferCapacity);
  let outputBuffers = validateBuffers(raw.outputBuffers, path + '.outputBuffers', allowedOutputs, def.outputBufferCapacity);
  let reservedOutput = validateBuffers(raw.reservedOutput, path + '.reservedOutput', allowedOutputs, def.outputBufferCapacity);

  if (definitionId === 'storage' || definitionId === 'mining_drill') {
    assert(Object.keys(inputBuffers).length === 0, path + '.inputBuffers 应为空');
    assert(Object.keys(reservedOutput).length === 0, path + '.reservedOutput 应为空');
  }
  if (definitionId === 'storage') {
    assert(Object.keys(outputBuffers).length === 0, path + '.outputBuffers 应为空');
  }
  if ((definitionId === 'smelter' || definitionId === 'assembler') && !recipe) {
    assert(Object.keys(inputBuffers).length === 0, path + '.inputBuffers 应在未选配方时为空');
    assert(Object.keys(outputBuffers).length === 0, path + '.outputBuffers 应在未选配方时为空');
    assert(Object.keys(reservedOutput).length === 0, path + '.reservedOutput 应在未选配方时为空');
  }

  let sharedStorage: Record<string, number> | undefined;
  if (definitionId === 'storage') {
    const rawStorage = raw.sharedStorage === undefined ? {} : raw.sharedStorage;
    assert(isRecord(rawStorage), path + '.sharedStorage 必须是物品数量对象');
    const storage: Record<string, number> = {};
    let totalStored = 0;
    for (const [itemId, value] of Object.entries(rawStorage)) {
      assert(ITEMS_BY_ID.has(itemId), path + '.sharedStorage 包含未知物品 ' + itemId);
      assert(typeof value === 'number' && Number.isSafeInteger(value) && value >= 0, path + '.sharedStorage.' + itemId + ' 必须是非负整数');
      storage[itemId] = value;
      totalStored += value;
    }
    assert(totalStored <= (def.storageCapacity ?? 0), path + '.sharedStorage 超出仓库总容量');
    sharedStorage = storage;
  } else {
    assert(raw.sharedStorage === undefined, path + '.sharedStorage 只能用于仓库');
  }

  let batch: BatchState | undefined;
  const rawBatch = raw.batch;
  if (rawBatch !== undefined && rawBatch !== null) {
    assert(isRecord(rawBatch), path + '.batch 必须是对象');
    assert(def.recipeBuildingType, path + '.batch 只能用于加工建筑');
    const batchRecipeId = readRequiredString(rawBatch, 'recipeId', path + '.batch');
    const batchRecipe = getRecipeDef(batchRecipeId);
    assert(!!batchRecipe && batchRecipe.buildingType === def.recipeBuildingType, path + '.batch.recipeId 无效');
    assert(recipe && recipe.id === batchRecipeId, path + '.batch 必须与当前配方一致');
    const progressTicks = readInteger(rawBatch, 'progressTicks', path + '.batch', 0, batchRecipe.durationTicks - 1);
    const startedAtTick = readInteger(rawBatch, 'startedAtTick', path + '.batch');
    batch = { recipeId: batchRecipeId, progressTicks, startedAtTick };

    const expectedReserved: Record<string, number> = {};
    for (const output of batchRecipe.outputs) expectedReserved[output.itemId] = output.qty;
    const reservedKeys = Object.keys(reservedOutput);
    assert(reservedKeys.length === Object.keys(expectedReserved).length, path + '.reservedOutput 与批次预留不一致');
    for (const [itemId, qty] of Object.entries(expectedReserved)) {
      assert(reservedOutput[itemId] === qty, path + '.reservedOutput 与批次预留不一致');
    }
  } else {
    assert(Object.keys(reservedOutput).length === 0, path + '.reservedOutput 在没有批次时必须为空');
  }

  for (const [itemId, reserved] of Object.entries(reservedOutput)) {
    const buffered = outputBuffers[itemId] ?? 0;
    assert(buffered + reserved <= def.outputBufferCapacity, path + ' 的输出与预留超出容量');
  }

  const normalized: BuildingNode = {
    id,
    definitionId,
    position: { x, y },
    enabled,
    extractionRemainder,
    inputBuffers,
    outputBuffers,
    reservedOutput,
  };
  if (recipeId !== undefined) normalized.recipeId = recipeId;
  if (sharedStorage !== undefined) normalized.sharedStorage = sharedStorage;
  if (batch) normalized.batch = batch;
  return normalized;
}

function parseConnections(raw: unknown): Connection[] {
  assert(Array.isArray(raw), 'connections 必须是数组');
  assert(raw.length <= MAX_CONNECTIONS, '连接数量超过上限');
  const connections: Connection[] = [];
  const ids = new Set<string>();
  for (let index = 0; index < raw.length; index++) {
    const entry = raw[index];
    const path = 'connections[' + index + ']';
    assert(isRecord(entry), path + ' 必须是对象');
    const id = readRequiredString(entry, 'id', path);
    assert(CONNECTION_ID_PATTERN.test(id), path + '.id 格式不符合规则');
    assert(!ids.has(id), '连接 ID 重复：' + id);
    ids.add(id);
    const connection: Connection = {
      id,
      sourceNodeId: readRequiredString(entry, 'sourceNodeId', path),
      sourcePortId: readRequiredString(entry, 'sourcePortId', path),
      targetNodeId: readRequiredString(entry, 'targetNodeId', path),
      targetPortId: readRequiredString(entry, 'targetPortId', path),
      itemId: readRequiredString(entry, 'itemId', path),
    };
    assert(connection.itemId === '*' || ITEMS_BY_ID.has(connection.itemId), path + '.itemId 未知物品');
    connections.push(connection);
  }
  return connections;
}

function parseWindowMap(
  raw: unknown,
  path: string,
  allowedKeys: ReadonlySet<string>,
  required: boolean,
): Record<string, number[]> {
  assert(isRecord(raw), path + ' 必须是对象');
  const result: Record<string, number[]> = {};
  for (const [key, value] of Object.entries(raw)) {
    assert(allowedKeys.has(key), path + ' 包含未知键 ' + key);
    assert(Array.isArray(value), path + '.' + key + ' 必须是数组');
    assert(value.length <= WINDOW, path + '.' + key + ' 历史长度超过 60');
    const samples: number[] = [];
    for (let i = 0; i < value.length; i++) {
      const sample = value[i];
      assert(typeof sample === 'number' && Number.isSafeInteger(sample) && sample >= 0, path + '.' + key + ' 含非法采样值');
      samples.push(sample);
    }
    result[key] = samples;
  }
  if (required) {
    for (const key of allowedKeys) {
      if (!(key in result)) result[key] = [];
    }
  }
  return result;
}

/**
 * Strictly validates an untrusted saved snapshot against the authoritative world.
 * Returns a normalized plain-value GameState or a human-readable error.
 */
export function validateGameStateSnapshot(raw: unknown, world: WorldDefinition): SnapshotValidationResult {
  try {
    validateWorld(world);
    assert(isRecord(raw), '存档快照必须是对象');
    assert(raw.schemaVersion === SCHEMA_VERSION, '不支持的存档 schemaVersion');
    assert(raw.worldId === world.worldId, '快照 worldId 与权威世界不一致');
    assert(raw.layoutHash === world.layoutHash, '快照 layoutHash 与权威世界不一致');
    const gameTick = readInteger(raw, 'gameTick', 'snapshot');
    assert(isPlaySpeed(raw.playSpeed), 'playSpeed 必须是 0、1 或 2');
    const playSpeed = raw.playSpeed as PlaySpeed;
    const nextId = readInteger(raw, 'nextId', 'snapshot', 1);
    const fairnessCursor = readInteger(raw, 'fairnessCursor', 'snapshot');

    assert(isRecord(raw.buildingNodes), 'buildingNodes 必须是对象');
    const buildingEntries = Object.entries(raw.buildingNodes);
    assert(buildingEntries.length <= MAX_BUILDINGS, '建筑数量超过上限');
    const buildingNodes: Record<string, BuildingNode> = {};
    let maxSequence = 0;
    for (const [key, value] of buildingEntries) {
      assert(key.length > 0 && key.length <= 100, '建筑键名无效');
      const building = parseBuilding(value, key);
      buildingNodes[key] = building;
      const match = BUILDING_ID_PATTERN.exec(building.id) as RegExpExecArray;
      maxSequence = Math.max(maxSequence, Number(match[2]));
    }
    for (const building of Object.values(buildingNodes)) {
      if (building.batch) {
        assert(
          building.batch.startedAtTick <= gameTick,
          building.id + '.batch.startedAtTick 不能晚于当前 gameTick',
        );
      }
    }

    const connections = parseConnections(raw.connections);
    for (const connection of connections) {
      const match = CONNECTION_ID_PATTERN.exec(connection.id) as RegExpExecArray;
      maxSequence = Math.max(maxSequence, Number(match[1]));
    }
    assert(nextId > maxSequence, 'nextId 必须大于已使用的最大编号');

    const stateForGraph = { buildingNodes, connections };
    const issues = validateConnectionGraph(world, stateForGraph);
    assert(issues.length === 0, issues.length > 0 ? issues[0].message + (issues[0].connectionId ? '（' + issues[0].connectionId + '）' : '') : '连接图无效');

    // Drill port binding consistency for buffers.
    for (const building of Object.values(buildingNodes)) {
      if (building.definitionId !== 'mining_drill') continue;
      const boundZoneId = getBoundZoneId(world, stateForGraph as GameState, building.id);
      const boundItemId = boundZoneId
        ? world.resourceZoneNodes.find((zone) => zone.id === boundZoneId)?.itemId
        : undefined;
      if (!boundItemId) {
        assert(Object.keys(building.outputBuffers).length === 0, building.id + ' 未绑定矿区时输出缓存必须为空');
        assert(Object.values(building.outputBuffers).every((qty) => qty === 0), building.id + ' 输出缓存无效');
      } else {
        for (const [itemId, qty] of Object.entries(building.outputBuffers)) {
          assert(itemId === boundItemId, building.id + ' 输出缓存与绑定矿区矿种不一致');
          assert(qty <= getBuildingDef('mining_drill').outputBufferCapacity, building.id + ' 输出缓存超出容量');
        }
      }
    }

    assert(isRecord(raw.rollingStats), 'rollingStats 必须是对象');
    const rawStats = raw.rollingStats;
    assert(isRecord(rawStats.itemProduction), 'rollingStats.itemProduction 必须是对象');
    assert(isRecord(rawStats.buildingOutput), 'rollingStats.buildingOutput 必须是对象');
    assert(isRecord(rawStats.edgeTransfers), 'rollingStats.edgeTransfers 必须是对象');
    const itemKeys = new Set(ALL_ITEMS.map((item) => item.id));
    const buildingKeys = new Set(Object.keys(buildingNodes));
    const edgeKeys = new Set(connections.map((connection) => connection.id));
    const itemProduction = parseWindowMap(rawStats.itemProduction, 'rollingStats.itemProduction', itemKeys, true);
    const buildingOutput = parseWindowMap(rawStats.buildingOutput, 'rollingStats.buildingOutput', buildingKeys, false);
    const edgeTransfers = parseWindowMap(rawStats.edgeTransfers, 'rollingStats.edgeTransfers', edgeKeys, false);
    for (const id of buildingKeys) {
      if (!(id in buildingOutput)) buildingOutput[id] = [];
    }
    for (const id of edgeKeys) {
      if (!(id in edgeTransfers)) edgeTransfers[id] = [];
    }
    const rollingStats: RollingStats = { itemProduction, buildingOutput, edgeTransfers };

    const reversedNodeIds: string[] = [];
    if (raw.reversedNodeIds !== undefined) {
      assert(Array.isArray(raw.reversedNodeIds), 'reversedNodeIds 必须是数组');
      const seenReversed = new Set<string>();
      for (const value of raw.reversedNodeIds) {
        assert(typeof value === 'string' && value.length > 0 && value.length <= 100, 'reversedNodeIds 包含无效节点 ID');
        assert(!seenReversed.has(value), 'reversedNodeIds 包含重复节点：' + value);
        assert(
          Object.prototype.hasOwnProperty.call(buildingNodes, value) ||
            world.resourceZoneNodes.some((zone) => zone.id === value),
          'reversedNodeIds 引用了不存在的节点：' + value,
        );
        seenReversed.add(value);
        reversedNodeIds.push(value);
      }
    }

    const state: GameState = {
      schemaVersion: SCHEMA_VERSION,
      worldId: world.worldId,
      layoutHash: world.layoutHash,
      gameTick,
      playSpeed,
      nextId,
      buildingNodes,
      connections,
      reversedNodeIds,
      fairnessCursor,
      rollingStats,
    };
    return { ok: true, state };
  } catch (error) {
    if (error instanceof SnapshotError) return { ok: false, error: error.message };
    return { ok: false, error: '存档快照校验失败' };
  }
}

export function validateAuthoritativeWorld(world: WorldDefinition): string | null {
  try {
    validateWorld(world);
    return null;
  } catch (error) {
    return error instanceof SnapshotError ? error.message : '世界定义校验失败';
  }
}

export function allBuildingTypes(): readonly BuildingType[] {
  return ALL_BUILDING_TYPES;
}

export function listAllRecipeIds(): string[] {
  return [...RECIPES_BY_ID.keys()];
}

export function describeRecipe(recipeId: string | undefined): string {
  const recipe = getRecipeDef(recipeId);
  return recipe ? recipe.name : '未选择配方';
}

export function describeBuildingType(type: BuildingType): string {
  return BUILDINGS_BY_ID.get(type)?.name ?? type;
}

export function allRecipesForType(type: BuildingType) {
  const def = getBuildingDef(type);
  return def.recipeBuildingType ? getRecipesForBuilding(def.recipeBuildingType) : [];
}

export function nodeItemName(itemId: string): string {
  return itemName(itemId);
}

export function zoneNodeSummary(zone: ResourceZoneNode): string {
  const item = getItemDef(zone.itemId);
  return (item?.name ?? zone.itemId) + '区 ' + (zone.zoneIndex === 0 ? 'A' : 'B');
}
