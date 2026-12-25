/**
 * Node Factory V1.0 domain model.
 * All persisted values are plain JSON-safe data; no timers, DOM objects or class instances.
 */

export const SCHEMA_VERSION = 2 as const;
export const GENERATOR_VERSION = 'v2-grouped-belt' as const;
export const GRID_SIZE = 20;
export const INDUSTRY_BUFFER_CAPACITY = 60;
export const STORAGE_CAPACITY = 1000;
export const RECIPE_INPUT_PORTS_PER_ITEM = 2;
export const RECIPE_OUTPUT_PORTS_PER_ITEM = 2;
export const DRILL_OUTPUT_PORTS = 2;
export const STORAGE_INPUT_PORTS = 4;
export const STORAGE_OUTPUT_PORTS = 4;
export const MINING_RATE_PER_MINUTE = 30;
export const ROLLING_WINDOW_TICKS = 60;
export const FIXED_UNITS_PER_ITEM = 60;

export type Rarity = 'common' | 'rare' | 'uncommon' | 'epic';
export type ItemKind = 'ore' | 'product';
export type BuildingType = 'mining_drill' | 'smelter' | 'assembler' | 'storage';
export type RecipeBuildingType = 'smelter' | 'assembler';
export type PlaySpeed = 0 | 1 | 2;

export interface Vec2 {
  x: number;
  y: number;
}

export interface ItemDef {
  id: string;
  name: string;
  kind: ItemKind;
  rarity?: Rarity;
  /** Asset key for approved ore/building icons. Products intentionally have no approved icon. */
  iconKey?: string;
  /** Temporary UI symbol/color for products without approved icons. */
  glyph?: string;
  color?: string;
}

export interface OreDef extends ItemDef {
  kind: 'ore';
  rarity: Rarity;
  iconKey: string;
  zonesPerResource: number;
  totalDepositCount: number;
  perDepositMaxRatePerMinute: number;
}

export interface RecipeInput {
  itemId: string;
  qty: number;
}

export interface RecipeDef {
  id: string;
  name: string;
  buildingType: RecipeBuildingType;
  inputs: RecipeInput[];
  outputs: RecipeInput[];
  /** Fixed simulation ticks (1 tick = 1 second of game time). */
  durationTicks: number;
  sortOrder: number;
}

export interface BuildingDef {
  id: BuildingType;
  name: string;
  iconKey: string;
  animated: boolean;
  inputBufferCapacity: number;
  outputBufferCapacity: number;
  storageCapacity?: number;
  miningRatePerMinute?: number;
  recipeBuildingType?: RecipeBuildingType;
}

export interface ResourceZoneNode {
  id: string;
  itemId: string;
  zoneIndex: number;
  rarity: Rarity;
  slotIndex: number;
  position: Vec2;
  depositCount: number;
  perDepositMaxRatePerMinute: number;
  maxRatePerMinute: number;
}

export interface WorldDefinition {
  worldId: string;
  userId: string;
  generatorVersion: string;
  seed: string;
  resourceZoneNodes: ResourceZoneNode[];
  layoutHash: string;
  createdAt: string;
}

export interface BatchState {
  recipeId: string;
  progressTicks: number;
  startedAtTick: number;
}

export interface BuildingNode {
  id: string;
  definitionId: BuildingType;
  position: Vec2;
  recipeId?: string;
  inputBuffers: Record<string, number>;
  outputBuffers: Record<string, number>;
  /** Mixed warehouse stock, itemId -> quantity. Only present on storage buildings. */
  sharedStorage?: Record<string, number>;
  reservedOutput: Record<string, number>;
  batch?: BatchState;
  /** Fixed-point remainder in 1/60 item units. */
  extractionRemainder: number;
  enabled: boolean;
}

export interface Connection {
  id: string;
  sourceNodeId: string;
  sourcePortId: string;
  targetNodeId: string;
  targetPortId: string;
  itemId: string;
}

export interface RollingStats {
  /** itemId -> per-tick produced item counts for at most the latest 60 ticks. */
  itemProduction: Record<string, number[]>;
  /** buildingId -> per-tick output item count for at most the latest 60 ticks. */
  buildingOutput: Record<string, number[]>;
  /** edgeId -> per-tick transferred item count for at most the latest 60 ticks. */
  edgeTransfers: Record<string, number[]>;
}

export interface GameState {
  schemaVersion: number;
  worldId: string;
  layoutHash: string;
  gameTick: number;
  /** 0 = paused, 1 = 1x, 2 = 2x. */
  playSpeed: PlaySpeed;
  nextId: number;
  buildingNodes: Record<string, BuildingNode>;
  connections: Connection[];
  /** Layout-only left/right mirror per node id; absent in older snapshots means empty. */
  reversedNodeIds: string[];
  fairnessCursor: number;
  rollingStats: RollingStats;
}

export type NodeStatusTone = 'running' | 'warning' | 'blocked' | 'paused' | 'idle';

export interface NodeStatus {
  code:
    | 'running'
    | 'paused'
    | 'blocked'
    | 'waiting'
    | 'no_recipe'
    | 'no_item'
    | 'no_zone'
    | 'idle';
  label: string;
  tone: NodeStatusTone;
  isWorking: boolean;
}

export interface InventoryLine {
  itemId: string;
  qty: number;
  capacity?: number;
}

export interface RemovedConnectionsSummary {
  connectionIds: string[];
  affectedNodeIds: string[];
}

export interface ChangeConflict {
  kind: 'recipe' | 'mining_binding' | 'delete';
  title: string;
  message: string;
  lines: string[];
  connectionIds: string[];
  discardedInventory: InventoryLine[];
  cancelsBatch?: {
    recipeId: string;
    progressTicks: number;
    durationTicks: number;
    lostInputs: RecipeInput[];
  };
  affectedNodeIds: string[];
}
