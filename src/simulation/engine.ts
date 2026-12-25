import {
  ALL_ITEMS,
  getBuildingDef,
  getItemDef,
  getRecipeDef,
  itemName,
} from '../domain/registry';
import {
  getBoundZoneId,
  getNodePorts,
  getResourceZone,
  isResourceZoneId,
} from '../domain/ports';
import { cloneGameState, getRecipeForBuilding } from '../domain/state';
import {
  FIXED_UNITS_PER_ITEM,
  ROLLING_WINDOW_TICKS,
  type BuildingNode,
  type Connection,
  type GameState,
  type WorldDefinition,
} from '../domain/types';

/**
 * Fair integer water-filling. Distributes 'total' units to slots with per-slot caps;
 * equal shares first, then leftover units rotate by 'cursor' so no slot starves.
 */
export function allocateFairUnits(
  total: number,
  caps: readonly number[],
  cursor = 0,
): number[] {
  const allocation = caps.map(() => 0);
  let remaining = Math.max(0, Math.floor(total));
  if (remaining === 0 || caps.length === 0) return allocation;

  while (remaining > 0) {
    const active: number[] = [];
    for (let i = 0; i < caps.length; i++) {
      if (caps[i] - allocation[i] > 0) active.push(i);
    }
    if (active.length === 0) break;
    const share = Math.floor(remaining / active.length);
    if (share === 0) {
      const start = ((cursor % active.length) + active.length) % active.length;
      for (let k = 0; k < active.length && remaining > 0; k++) {
        const index = active[(start + k) % active.length];
        allocation[index] += 1;
        remaining -= 1;
      }
      break;
    }
    let gave = 0;
    for (const index of active) {
      const grant = Math.min(share, caps[index] - allocation[index], remaining);
      if (grant > 0) {
        allocation[index] += grant;
        remaining -= grant;
        gave += grant;
      }
    }
    if (gave === 0) break;
  }
  return allocation;
}

function pushWindow(history: number[] | undefined, value: number): number[] {
  const previous = history ?? [];
  if (previous.length >= ROLLING_WINDOW_TICKS) {
    return [...previous.slice(previous.length - (ROLLING_WINDOW_TICKS - 1)), value];
  }
  return [...previous, value];
}

function getBuildingOutputSupply(building: BuildingNode, itemId: string, portId: string): number {
  if (building.definitionId === 'storage') {
    if (portId !== 'out' || building.selectedItemId !== itemId) return 0;
    return building.sharedStorage ?? 0;
  }
  return building.outputBuffers[itemId] ?? 0;
}

function getTargetInputCapacity(
  building: BuildingNode,
  itemId: string,
  portId: string,
): number {
  if (!building.enabled) return 0;
  if (building.definitionId === 'storage') {
    if (portId !== 'in' || building.selectedItemId !== itemId) return 0;
    const capacity = getBuildingDef('storage').storageCapacity ?? 0;
    return Math.max(0, capacity - (building.sharedStorage ?? 0));
  }
  if (building.definitionId === 'smelter' || building.definitionId === 'assembler') {
    const recipe = getRecipeForBuilding(building);
    if (!recipe) return 0;
    const input = recipe.inputs.find((entry) => entry.itemId === itemId);
    if (!input || portId !== 'in:' + itemId) return 0;
    return Math.max(
      0,
      getBuildingDef(building.definitionId).inputBufferCapacity - (building.inputBuffers[itemId] ?? 0),
    );
  }
  return 0;
}

function isOrdinaryTransportConnection(world: WorldDefinition, connection: Connection): boolean {
  if (isResourceZoneId(world, connection.sourceNodeId)) return false;
  return true;
}

/**
 * Executes exactly one fixed 1-second tick.
 * Phases follow the design: snapshot tick-start buffers -> mining allocation ->
 * global transfer plan -> atomic commit -> processing batches -> statistics.
 */
export function stepSimulation(world: WorldDefinition, state: GameState): GameState {
  const next = cloneGameState(state);
  const itemProducedThisTick: Record<string, number> = {};
  const buildingProducedThisTick: Record<string, number> = {};
  const edgeTransfersThisTick: Record<string, number> = {};
  const addProduced = (itemId: string, qty: number): void => {
    if (qty <= 0) return;
    itemProducedThisTick[itemId] = (itemProducedThisTick[itemId] ?? 0) + qty;
  };
  const addBuildingProduced = (buildingId: string, qty: number): void => {
    if (qty <= 0) return;
    buildingProducedThisTick[buildingId] = (buildingProducedThisTick[buildingId] ?? 0) + qty;
  };
  const addEdgeTransfer = (edgeId: string, qty: number): void => {
    if (qty <= 0) return;
    edgeTransfersThisTick[edgeId] = (edgeTransfersThisTick[edgeId] ?? 0) + qty;
  };

  // -------------------------------------------------------------------------
  // Phase 2: mining allocation. Resource zones are shared numeric pools; each
  // drill uses a fixed-point accumulator (1/60 item units) so fractional rates
  // never vanish to floating point rounding.
  // -------------------------------------------------------------------------
  const bindingByDrill = new Map<string, Connection>();
  const drillsByZone = new Map<string, string[]>();
  for (const connection of state.connections) {
    if (!isResourceZoneId(world, connection.sourceNodeId)) continue;
    const target = state.buildingNodes[connection.targetNodeId];
    if (!target || target.definitionId !== 'mining_drill') continue;
    bindingByDrill.set(target.id, connection);
    const list = drillsByZone.get(connection.sourceNodeId);
    if (list) list.push(target.id);
    else drillsByZone.set(connection.sourceNodeId, [target.id]);
  }

  for (const zone of world.resourceZoneNodes) {
    const drillIds = [...new Set(drillsByZone.get(zone.id) ?? [])].sort();
    if (drillIds.length === 0) continue;
    const demandCaps: number[] = [];
    for (const drillId of drillIds) {
      const building = state.buildingNodes[drillId];
      if (!building || !building.enabled) {
        demandCaps.push(0);
        continue;
      }
      const def = getBuildingDef('mining_drill');
      const maxUnits = def.miningRatePerMinute ?? 0;
      const freeCapacity = Math.max(
        0,
        def.outputBufferCapacity - (building.outputBuffers[zone.itemId] ?? 0),
      );
      const remainder = building.extractionRemainder;
      const bufferLimit =
        freeCapacity > 0
          ? freeCapacity * FIXED_UNITS_PER_ITEM + (FIXED_UNITS_PER_ITEM - 1) - remainder
          : 0;
      demandCaps.push(Math.max(0, Math.min(maxUnits, bufferLimit)));
    }
    const budgetUnits = zone.maxRatePerMinute;
    const grants = allocateFairUnits(budgetUnits, demandCaps, state.fairnessCursor);
    for (let i = 0; i < drillIds.length; i++) {
      const drillId = drillIds[i];
      const grant = grants[i];
      if (grant <= 0) continue;
      const target = next.buildingNodes[drillId];
      const sourceDrill = state.buildingNodes[drillId];
      if (!target || !sourceDrill || !sourceDrill.enabled) continue;
      const totalUnits = sourceDrill.extractionRemainder + grant;
      const produced = Math.floor(totalUnits / FIXED_UNITS_PER_ITEM);
      target.extractionRemainder = totalUnits % FIXED_UNITS_PER_ITEM;
      if (produced > 0) {
        target.outputBuffers[zone.itemId] = (target.outputBuffers[zone.itemId] ?? 0) + produced;
        addProduced(zone.itemId, produced);
        addBuildingProduced(drillId, produced);
        const binding = bindingByDrill.get(drillId);
        if (binding) addEdgeTransfer(binding.id, produced);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Phase 3: plan ordinary transfers once using tick-start output stock and
  // tick-start free input capacity. New mining output cannot cross an edge in
  // this tick; processing output is committed later and can move next tick.
  // -------------------------------------------------------------------------
  interface SourcePortSupply {
    nodeId: string;
    portId: string;
    itemId: string;
    available: number;
  }
  const sourceSupplyByKey = new Map<string, SourcePortSupply>();
  const buildingIds = Object.keys(state.buildingNodes).sort();
  for (const buildingId of buildingIds) {
    const building = state.buildingNodes[buildingId];
    if (!building || !building.enabled) continue;
    const outputPorts = getNodePorts(world, state, buildingId).filter(
      (port) => port.direction === 'source',
    );
    for (const port of outputPorts) {
      const available = getBuildingOutputSupply(building, port.itemId, port.id);
      if (available <= 0) continue;
      sourceSupplyByKey.set(buildingId + '|' + port.id, {
        nodeId: buildingId,
        portId: port.id,
        itemId: port.itemId,
        available,
      });
    }
  }

  const targetRemaining = new Map<string, number>();
  const groups = new Map<string, { supply: SourcePortSupply; connections: Connection[] }>();
  for (const connection of state.connections) {
    if (!isOrdinaryTransportConnection(world, connection)) continue;
    const sourceBuilding = state.buildingNodes[connection.sourceNodeId];
    const targetBuilding = state.buildingNodes[connection.targetNodeId];
    if (!sourceBuilding || !targetBuilding) continue;
    if (!sourceBuilding.enabled || !targetBuilding.enabled) continue;
    if (targetBuilding.definitionId === 'mining_drill') continue;
    const sourceKey = connection.sourceNodeId + '|' + connection.sourcePortId;
    const supply = sourceSupplyByKey.get(sourceKey);
    if (!supply || supply.itemId !== connection.itemId) continue;
    const targetKey = connection.targetNodeId + '|' + connection.targetPortId;
    if (!targetRemaining.has(targetKey)) {
      targetRemaining.set(
        targetKey,
        getTargetInputCapacity(targetBuilding, connection.itemId, connection.targetPortId),
      );
    }
    if ((targetRemaining.get(targetKey) ?? 0) <= 0) continue;
    let group = groups.get(sourceKey);
    if (!group) {
      group = { supply, connections: [] };
      groups.set(sourceKey, group);
    }
    group.connections.push(connection);
  }

  const cursor = state.fairnessCursor >>> 0;
  const edgeScore = (edge: Connection): number =>
    (state.rollingStats.edgeTransfers[edge.id] ?? []).reduce((sum, value) => sum + value, 0);

  // Sources and edges with less recent throughput go first. That historical
  // tie-breaker prevents periodic remainder events (e.g. one item every two
  // ticks) from permanently aligning with a rotating cursor and starving a branch.
  const sourceEntries = [...groups.entries()].map(([key, group]) => ({
    key,
    group,
    score: group.connections.reduce((sum, edge) => sum + edgeScore(edge), 0),
  }));
  const sourceCount = sourceEntries.length;
  const sourceStart = sourceCount > 0 ? cursor % sourceCount : 0;
  const baseSourceOrder = [...sourceEntries].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const rotatedSourceRank = new Map<string, number>();
  baseSourceOrder.forEach((entry, index) => {
    rotatedSourceRank.set(entry.key, (index - sourceStart + sourceCount) % sourceCount);
  });
  sourceEntries.sort((a, b) => {
    if (a.score !== b.score) return a.score - b.score;
    return (rotatedSourceRank.get(a.key) ?? 0) - (rotatedSourceRank.get(b.key) ?? 0);
  });
  const transfersByEdge = new Map<string, number>();

  for (const sourceEntry of sourceEntries) {
    const group = sourceEntry.group;
    const baseEdges = [...group.connections].sort((a, b) =>
      a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
    );
    if (baseEdges.length === 0) continue;
    const edgeStart = cursor % baseEdges.length;
    const rotatedEdgeRank = new Map<string, number>();
    baseEdges.forEach((edge, index) => {
      rotatedEdgeRank.set(edge.id, (index - edgeStart + baseEdges.length) % baseEdges.length);
    });
    const edges = [...group.connections].sort((a, b) => {
      const scoreDiff = edgeScore(a) - edgeScore(b);
      if (scoreDiff !== 0) return scoreDiff;
      return (rotatedEdgeRank.get(a.id) ?? 0) - (rotatedEdgeRank.get(b.id) ?? 0);
    });
    const caps: number[] = [];
    for (const edge of edges) {
      const targetKey = edge.targetNodeId + '|' + edge.targetPortId;
      caps.push(targetRemaining.get(targetKey) ?? 0);
    }
    const allocations = allocateFairUnits(group.supply.available, caps, cursor);
    for (let i = 0; i < edges.length; i++) {
      const amount = allocations[i];
      if (amount <= 0) continue;
      const edge = edges[i];
      const targetKey = edge.targetNodeId + '|' + edge.targetPortId;
      targetRemaining.set(targetKey, (targetRemaining.get(targetKey) ?? 0) - amount);
      transfersByEdge.set(edge.id, amount);
    }
  }

  // -------------------------------------------------------------------------
  // Phase 4: atomic commit of the transfer plan on the cloned state.
  // -------------------------------------------------------------------------
  for (const connection of state.connections) {
    const amount = transfersByEdge.get(connection.id) ?? 0;
    if (amount <= 0) continue;
    const source = next.buildingNodes[connection.sourceNodeId];
    const target = next.buildingNodes[connection.targetNodeId];
    if (!source || !target) continue;
    if (source.definitionId === 'storage') {
      source.sharedStorage = (source.sharedStorage ?? 0) - amount;
    } else {
      source.outputBuffers[connection.itemId] =
        (source.outputBuffers[connection.itemId] ?? 0) - amount;
    }
    if (target.definitionId === 'storage') {
      target.sharedStorage = (target.sharedStorage ?? 0) + amount;
    } else {
      target.inputBuffers[connection.itemId] =
        (target.inputBuffers[connection.itemId] ?? 0) + amount;
    }
    addEdgeTransfer(connection.id, amount);
  }

  // -------------------------------------------------------------------------
  // Phase 5: smelting / assembling batches. Inputs are deducted at start and
  // output space is reserved before the batch begins.
  // -------------------------------------------------------------------------
  for (const buildingId of Object.keys(next.buildingNodes).sort()) {
    const building = next.buildingNodes[buildingId];
    if (!building.enabled) continue;
    if (building.definitionId !== 'smelter' && building.definitionId !== 'assembler') continue;
    const def = getBuildingDef(building.definitionId);
    const recipe = getRecipeForBuilding(building);
    if (!recipe) continue;
    const outputCapacity = def.outputBufferCapacity;

    if (building.batch) {
      building.batch.progressTicks += 1;
      if (building.batch.progressTicks >= recipe.durationTicks) {
        let producedQuantity = 0;
        for (const output of recipe.outputs) {
          building.outputBuffers[output.itemId] =
            (building.outputBuffers[output.itemId] ?? 0) + output.qty;
          const remainingReserved = Math.max(
            0,
            (building.reservedOutput[output.itemId] ?? 0) - output.qty,
          );
          if (remainingReserved === 0) delete building.reservedOutput[output.itemId];
          else building.reservedOutput[output.itemId] = remainingReserved;
          addProduced(output.itemId, output.qty);
          producedQuantity += output.qty;
        }
        building.batch = undefined;
        addBuildingProduced(buildingId, producedQuantity);
      }
      continue;
    }

    const hasInputs = recipe.inputs.every(
      (input) => (building.inputBuffers[input.itemId] ?? 0) >= input.qty,
    );
    const hasOutputSpace = recipe.outputs.every(
      (output) =>
        (building.outputBuffers[output.itemId] ?? 0) +
          (building.reservedOutput[output.itemId] ?? 0) +
          output.qty <=
        outputCapacity,
    );
    if (!hasInputs || !hasOutputSpace) continue;

    for (const input of recipe.inputs) {
      building.inputBuffers[input.itemId] =
        (building.inputBuffers[input.itemId] ?? 0) - input.qty;
    }
    for (const output of recipe.outputs) {
      building.reservedOutput[output.itemId] =
        (building.reservedOutput[output.itemId] ?? 0) + output.qty;
    }
    building.batch = {
      recipeId: recipe.id,
      progressTicks: 1,
      startedAtTick: state.gameTick,
    };
    if (recipe.durationTicks <= 1) {
      let producedQuantity = 0;
      for (const output of recipe.outputs) {
        building.outputBuffers[output.itemId] =
          (building.outputBuffers[output.itemId] ?? 0) + output.qty;
        delete building.reservedOutput[output.itemId];
        addProduced(output.itemId, output.qty);
        producedQuantity += output.qty;
      }
      building.batch = undefined;
      addBuildingProduced(buildingId, producedQuantity);
    }
  }

  // -------------------------------------------------------------------------
  // Phase 6: rolling 60-tick statistics and deterministic tick metadata.
  // -------------------------------------------------------------------------
  for (const item of ALL_ITEMS) {
    next.rollingStats.itemProduction[item.id] = pushWindow(
      state.rollingStats.itemProduction[item.id],
      itemProducedThisTick[item.id] ?? 0,
    );
  }
  for (const buildingId of Object.keys(next.buildingNodes)) {
    next.rollingStats.buildingOutput[buildingId] = pushWindow(
      state.rollingStats.buildingOutput[buildingId],
      buildingProducedThisTick[buildingId] ?? 0,
    );
  }
  for (const connection of next.connections) {
    next.rollingStats.edgeTransfers[connection.id] = pushWindow(
      state.rollingStats.edgeTransfers[connection.id],
      edgeTransfersThisTick[connection.id] ?? 0,
    );
  }
  for (const key of Object.keys(next.rollingStats.buildingOutput)) {
    if (!next.buildingNodes[key]) delete next.rollingStats.buildingOutput[key];
  }
  const edgeIds = new Set(next.connections.map((connection) => connection.id));
  for (const key of Object.keys(next.rollingStats.edgeTransfers)) {
    if (!edgeIds.has(key)) delete next.rollingStats.edgeTransfers[key];
  }

  next.gameTick = state.gameTick + 1;
  next.fairnessCursor = (state.fairnessCursor + 1) % 1_000_000;
  return next;
}

/** Applies play speed. Paused games (speed 0) never advance tick or statistics. */
export function advanceSimulation(world: WorldDefinition, state: GameState): GameState {
  if (state.playSpeed === 0) return state;
  return stepSimulation(world, state);
}

export function simulateTicks(world: WorldDefinition, state: GameState, ticks: number): GameState {
  let current = state;
  for (let i = 0; i < ticks; i++) current = stepSimulation(world, current);
  return current;
}

export function describeItem(itemId: string): string {
  return getRecipeDef(itemId)?.name ?? getItemDef(itemId)?.name ?? itemName(itemId);
}

export function describeRecipeName(recipeId: string | undefined): string {
  return getRecipeDef(recipeId)?.name ?? '未选配方';
}

export function getResourceZoneForDrill(world: WorldDefinition, state: GameState, drillId: string) {
  const zoneId = getBoundZoneId(world, state, drillId);
  return zoneId ? getResourceZone(world, zoneId) : undefined;
}
