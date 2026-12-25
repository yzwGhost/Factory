import {
  ALL_ITEMS,
  getBuildingDef,
} from '../domain/registry';
import {
  getNodePorts,
  isResourceZoneId,
  type PortDef,
} from '../domain/ports';
import {
  cloneGameState,
  getRecipeForBuilding,
  getStorageUsed,
} from '../domain/state';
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

function sourcePoolKey(nodeId: string, itemId: string): string {
  return nodeId + '|' + itemId;
}

interface TransferOpportunity {
  edgeId: string;
  itemId: string;
  sourceNodeId: string;
  targetNodeId: string;
  targetBudgetKey: string;
  sourcePoolKey: string;
  score: number;
}

function edgeHistoryScore(state: GameState, edgeId: string): number {
  return (state.rollingStats.edgeTransfers[edgeId] ?? []).reduce((sum, value) => sum + value, 0);
}

function rotateRank(keys: readonly string[], cursor: number): Map<string, number> {
  const start = keys.length > 0 ? cursor % keys.length : 0;
  const rank = new Map<string, number>();
  keys.forEach((key, index) => {
    rank.set(key, (index - start + keys.length) % keys.length);
  });
  return rank;
}

/**
 * Executes exactly one fixed 1-second tick.
 * Phases: snapshot tick-start buffers -> mining allocation -> global transfer plan ->
 * atomic commit -> processing batches -> statistics.
 * Warehouse storage is mixed; generic pipes pull the item demanded by their target.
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
  // Phase 2: mining allocation (resource zone budget shared by bound drills).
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
    const grants = allocateFairUnits(zone.maxRatePerMinute, demandCaps, state.fairnessCursor);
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
  // Phase 3: global ordinary transfer plan using tick-start stock/capacity.
  // Source supply is pooled by (building, item) so multiple independent ports
  // share one output buffer without double-spending. Target demand is pooled by
  // (building, item) for recipe inputs and by building for mixed warehouses.
  // -------------------------------------------------------------------------
  const buildingIds = Object.keys(state.buildingNodes).sort();
  const portsByNode = new Map<string, PortDef[]>();
  const sourceSupply = new Map<string, number>();
  for (const buildingId of buildingIds) {
    const building = state.buildingNodes[buildingId];
    if (!building) continue;
    const ports = getNodePorts(world, state, buildingId);
    portsByNode.set(buildingId, ports);
    if (!building.enabled) continue;
    if (building.definitionId === 'storage') {
      for (const [itemId, qty] of Object.entries(building.sharedStorage ?? {})) {
        if (qty > 0) sourceSupply.set(sourcePoolKey(buildingId, itemId), qty);
      }
    } else {
      for (const port of ports) {
        if (port.direction !== 'source' || port.generic || port.itemId === '*') continue;
        const available = building.outputBuffers[port.itemId] ?? 0;
        if (available > 0) sourceSupply.set(sourcePoolKey(buildingId, port.itemId), available);
      }
    }
  }

  const targetRemaining = new Map<string, number>();
  const opportunities: TransferOpportunity[] = [];

  for (const connection of state.connections) {
    if (isResourceZoneId(world, connection.sourceNodeId)) continue;
    const sourceBuilding = state.buildingNodes[connection.sourceNodeId];
    const targetBuilding = state.buildingNodes[connection.targetNodeId];
    if (!sourceBuilding || !targetBuilding) continue;
    if (!sourceBuilding.enabled || !targetBuilding.enabled) continue;
    if (targetBuilding.definitionId === 'mining_drill') continue;

    const sourcePorts = portsByNode.get(sourceBuilding.id) ?? [];
    const targetPorts = portsByNode.get(targetBuilding.id) ?? [];
    const sourcePort = sourcePorts.find(
      (port) => port.id === connection.sourcePortId && port.direction === 'source',
    );
    const targetPort = targetPorts.find(
      (port) => port.id === connection.targetPortId && port.direction === 'target',
    );
    if (!sourcePort || !targetPort) continue;

    const candidateItems: string[] = [];
    if (connection.itemId === '*') {
      if (!sourcePort.generic || !targetPort.generic) continue;
      const prefix = sourceBuilding.id + '|';
      for (const [key, qty] of sourceSupply) {
        if (qty > 0 && key.startsWith(prefix)) candidateItems.push(key.slice(prefix.length));
      }
    } else {
      if (sourcePort.generic && targetPort.generic) continue;
      if (!sourcePort.generic && sourcePort.itemId === '*') continue;
      if (targetPort.itemId === '*' && !targetPort.generic) continue;
      if (!sourcePort.generic && sourcePort.itemId !== connection.itemId) continue;
      if (!targetPort.generic && targetPort.itemId !== connection.itemId) continue;
      candidateItems.push(connection.itemId);
    }

    const edgeScore = edgeHistoryScore(state, connection.id);
    for (const itemId of candidateItems) {
      if (!itemId || itemId === '*') continue;
      const poolKey = sourcePoolKey(sourceBuilding.id, itemId);
      if ((sourceSupply.get(poolKey) ?? 0) <= 0) continue;

      let budgetKey: string;
      if (targetBuilding.definitionId === 'storage') {
        if (!targetPort.generic) continue;
        budgetKey = 'storage:' + targetBuilding.id;
        if (!targetRemaining.has(budgetKey)) {
          const capacity = getBuildingDef('storage').storageCapacity ?? 0;
          targetRemaining.set(budgetKey, Math.max(0, capacity - getStorageUsed(targetBuilding)));
        }
      } else {
        if (!targetPort.generic && targetPort.itemId !== itemId) continue;
        const recipe = getRecipeForBuilding(targetBuilding);
        if (!recipe || !recipe.inputs.some((input) => input.itemId === itemId)) continue;
        budgetKey = 'input:' + targetBuilding.id + ':' + itemId;
        if (!targetRemaining.has(budgetKey)) {
          const capacity = getBuildingDef(targetBuilding.definitionId).inputBufferCapacity;
          targetRemaining.set(
            budgetKey,
            Math.max(0, capacity - (targetBuilding.inputBuffers[itemId] ?? 0)),
          );
        }
      }
      if ((targetRemaining.get(budgetKey) ?? 0) <= 0) continue;

      opportunities.push({
        edgeId: connection.id,
        itemId,
        sourceNodeId: sourceBuilding.id,
        targetNodeId: targetBuilding.id,
        targetBudgetKey: budgetKey,
        sourcePoolKey: poolKey,
        score: edgeScore,
      });
    }
  }

  const groups = new Map<string, TransferOpportunity[]>();
  for (const opportunity of opportunities) {
    const list = groups.get(opportunity.sourcePoolKey);
    if (list) list.push(opportunity);
    else groups.set(opportunity.sourcePoolKey, [opportunity]);
  }

  const cursor = state.fairnessCursor >>> 0;
  const groupEntries = [...groups.entries()].map(([key, ops]) => {
    const uniqueEdges = new Set(ops.map((op) => op.edgeId));
    let score = 0;
    for (const edgeId of uniqueEdges) score += edgeHistoryScore(state, edgeId);
    return { key, ops, score };
  });
  const baseGroupKeys = groupEntries
    .map((entry) => entry.key)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const groupRank = rotateRank(baseGroupKeys, cursor);
  groupEntries.sort((a, b) => {
    if (a.score !== b.score) return a.score - b.score;
    return (groupRank.get(a.key) ?? 0) - (groupRank.get(b.key) ?? 0);
  });

  const transferPlan: Array<{
    edgeId: string;
    itemId: string;
    sourceNodeId: string;
    targetNodeId: string;
    amount: number;
  }> = [];

  for (const entry of groupEntries) {
    const supply = sourceSupply.get(entry.key) ?? 0;
    if (supply <= 0) continue;

    // Pool opportunities by shared target budget so multiple ports feeding the
    // same target input buffer or mixed warehouse cannot oversell its capacity.
    const bucketMap = new Map<string, TransferOpportunity[]>();
    for (const op of entry.ops) {
      const list = bucketMap.get(op.targetBudgetKey);
      if (list) list.push(op);
      else bucketMap.set(op.targetBudgetKey, [op]);
    }
    const bucketEntries = [...bucketMap.entries()].map(([budgetKey, ops]) => {
      let score = 0;
      const edges = new Set<string>();
      for (const op of ops) {
        if (!edges.has(op.edgeId)) {
          edges.add(op.edgeId);
          score += edgeHistoryScore(state, op.edgeId);
        }
      }
      return { budgetKey, ops, score };
    });
    const baseBucketKeys = bucketEntries
      .map((bucket) => bucket.budgetKey)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const bucketRank = rotateRank(baseBucketKeys, cursor);
    bucketEntries.sort((a, b) => {
      if (a.score !== b.score) return a.score - b.score;
      return (bucketRank.get(a.budgetKey) ?? 0) - (bucketRank.get(b.budgetKey) ?? 0);
    });
    const bucketCaps = bucketEntries.map((bucket) => targetRemaining.get(bucket.budgetKey) ?? 0);
    const bucketAllocations = allocateFairUnits(supply, bucketCaps, cursor);

    for (let i = 0; i < bucketEntries.length; i++) {
      const bucketAlloc = bucketAllocations[i];
      if (bucketAlloc <= 0) continue;
      const bucket = bucketEntries[i];
      const baseOpKeys = bucket.ops
        .map((op) => op.edgeId + '|' + op.itemId)
        .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      const opRank = rotateRank(baseOpKeys, cursor);
      const orderedOps = [...bucket.ops].sort((a, b) => {
        if (a.score !== b.score) return a.score - b.score;
        return (
          (opRank.get(a.edgeId + '|' + a.itemId) ?? 0) -
          (opRank.get(b.edgeId + '|' + b.itemId) ?? 0)
        );
      });
      const opCaps = orderedOps.map(() => bucketAlloc);
      const opAllocations = allocateFairUnits(bucketAlloc, opCaps, cursor);
      let bucketUsed = 0;
      for (let j = 0; j < orderedOps.length; j++) {
        const amount = opAllocations[j];
        if (amount <= 0) continue;
        const op = orderedOps[j];
        bucketUsed += amount;
        transferPlan.push({
          edgeId: op.edgeId,
          itemId: op.itemId,
          sourceNodeId: op.sourceNodeId,
          targetNodeId: op.targetNodeId,
          amount,
        });
      }
      targetRemaining.set(
        bucket.budgetKey,
        (targetRemaining.get(bucket.budgetKey) ?? 0) - bucketUsed,
      );
    }
  }

  // -------------------------------------------------------------------------
  // Phase 4: atomic commit of the planned transfers on the cloned state.
  // -------------------------------------------------------------------------
  for (const transfer of transferPlan) {
    if (transfer.amount <= 0) continue;
    const source = next.buildingNodes[transfer.sourceNodeId];
    const target = next.buildingNodes[transfer.targetNodeId];
    if (!source || !target) continue;
    if (source.definitionId === 'storage') {
      const stock = source.sharedStorage ?? {};
      const remaining = (stock[transfer.itemId] ?? 0) - transfer.amount;
      if (remaining > 0) stock[transfer.itemId] = remaining;
      else delete stock[transfer.itemId];
      source.sharedStorage = stock;
    } else {
      source.outputBuffers[transfer.itemId] =
        (source.outputBuffers[transfer.itemId] ?? 0) - transfer.amount;
    }
    if (target.definitionId === 'storage') {
      const stock = target.sharedStorage ?? {};
      stock[transfer.itemId] = (stock[transfer.itemId] ?? 0) + transfer.amount;
      target.sharedStorage = stock;
    } else {
      target.inputBuffers[transfer.itemId] =
        (target.inputBuffers[transfer.itemId] ?? 0) + transfer.amount;
    }
    addEdgeTransfer(transfer.edgeId, transfer.amount);
  }

  // -------------------------------------------------------------------------
  // Phase 5: smelting / assembling batches with upfront input deduction and
  // reserved output space.
  // -------------------------------------------------------------------------
  for (const buildingId of Object.keys(next.buildingNodes).sort()) {
    const building: BuildingNode = next.buildingNodes[buildingId];
    if (!building.enabled) continue;
    if (building.definitionId !== 'smelter' && building.definitionId !== 'assembler') continue;
    const def = getBuildingDef(building.definitionId);
    const recipe = getRecipeForBuilding(building);
    if (!recipe) continue;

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
        def.outputBufferCapacity,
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
  // Phase 6: rolling 60-tick statistics and deterministic metadata.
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
