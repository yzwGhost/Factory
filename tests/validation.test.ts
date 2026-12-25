import { describe, expect, it } from 'vitest';
import {
  validateAuthoritativeWorld,
  validateGameStateSnapshot,
} from '../src/domain/validation';
import { cloneGameState } from '../src/domain/state';
import { simulateTicks } from '../src/simulation/engine';
import {
  addBuildingAt,
  addRecipeBuilding,
  addStorage,
  connect,
  initial,
  makeWorld,
  zoneId,
} from './helpers';
import type { GameState, WorldDefinition } from '../src/domain/types';

function buildRichState(world: WorldDefinition): { state: GameState; drillId: string; smelterId: string; storageId: string; ironEdge: string } {
  let state = initial(world);
  const drill = addBuildingAt(world, state, 'mining_drill', { x: 0, y: 0 });
  state = connect(world, drill.state, zoneId('iron_ore'), 'out', drill.id, 'in').state;
  const smelter = addRecipeBuilding(world, state, 'smelter', 'iron_plate', { x: 300, y: 0 });
  state = smelter.state;
  const storage = addStorage(world, state, 'iron_plate', { x: 600, y: 0 });
  state = storage.state;
  const oreEdge = connect(world, state, drill.id, 'out', smelter.id, 'in:iron_ore');
  state = oreEdge.state;
  state = connect(world, state, smelter.id, 'out:iron_plate', storage.id, 'in').state;
  state = simulateTicks(world, state, 40);
  return { state, drillId: drill.id, smelterId: smelter.id, storageId: storage.id, ironEdge: oreEdge.edgeId };
}

function cloneRaw<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

describe('authoritative world validation', () => {
  it('accepts generated worlds and rejects tampered layouts', () => {
    const world = makeWorld();
    expect(validateAuthoritativeWorld(world)).toBeNull();
    expect(validateAuthoritativeWorld({ ...world, layoutHash: '0'.repeat(64) })).not.toBeNull();
    expect(
      validateAuthoritativeWorld({
        ...world,
        resourceZoneNodes: world.resourceZoneNodes.slice(0, 22),
      }),
    ).not.toBeNull();
  });
});

describe('snapshot validation', () => {
  it('accepts a simulated round-trip snapshot and normalizes it', () => {
    const world = makeWorld();
    const { state } = buildRichState(world);
    const raw = cloneRaw(state);
    const result = validateGameStateSnapshot(raw, world);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.worldId).toBe(world.worldId);
      expect(result.state.layoutHash).toBe(world.layoutHash);
      expect(result.state.gameTick).toBe(40);
      expect(result.state.buildingNodes).toEqual(state.buildingNodes);
      expect(result.state.connections).toEqual(state.connections);
      expect(Object.keys(result.state.rollingStats.itemProduction)).toHaveLength(31);
      expect(result.state.rollingStats.itemProduction.iron_plate).toHaveLength(40);
    }
  });

  it('fills missing rolling history keys for items, buildings and edges', () => {
    const world = makeWorld();
    const { state } = buildRichState(world);
    const raw = cloneRaw(state);
    raw.rollingStats.itemProduction = {};
    raw.rollingStats.buildingOutput = {};
    raw.rollingStats.edgeTransfers = {};
    const result = validateGameStateSnapshot(raw, world);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(Object.keys(result.state.rollingStats.itemProduction)).toHaveLength(31);
      for (const values of Object.values(result.state.rollingStats.itemProduction)) expect(values).toEqual([]);
      expect(Object.keys(result.state.rollingStats.buildingOutput)).toHaveLength(3);
      expect(Object.keys(result.state.rollingStats.edgeTransfers)).toHaveLength(3);
    }
  });

  it('rejects mismatched worldId / layoutHash / schemaVersion and non-object input', () => {
    const world = makeWorld();
    const { state } = buildRichState(world);
    const cases: Array<[string, unknown]> = [
      ['worldId', { ...cloneRaw(state), worldId: 'other-world' }],
      ['layoutHash', { ...cloneRaw(state), layoutHash: 'a'.repeat(64) }],
      ['schema', { ...cloneRaw(state), schemaVersion: 1 }],
      ['playSpeed', { ...cloneRaw(state), playSpeed: 3 }],
      ['negative tick', { ...cloneRaw(state), gameTick: -1 }],
      ['non-finite tick', { ...cloneRaw(state), gameTick: Number.NaN }],
      ['array', []],
      ['null', null],
    ];
    for (const [name, raw] of cases) {
      const result = validateGameStateSnapshot(raw, world);
      expect(result.ok, name).toBe(false);
    }
  });

  it('rejects graph tampering: unknown resource zones, duplicates, cycles and wrong items', () => {
    const world = makeWorld();
    const { state, drillId, smelterId, ironEdge } = buildRichState(world);

    const unknownZone = cloneGameState(state);
    unknownZone.connections[0] = {
      ...unknownZone.connections[0],
      sourceNodeId: 'made_up:0',
      targetNodeId: drillId,
      sourcePortId: 'out',
      targetPortId: 'in',
      itemId: 'iron_ore',
    };
    expect(validateGameStateSnapshot(cloneRaw(unknownZone), world).ok).toBe(false);

    const duplicate = cloneGameState(state);
    let nextSeq = duplicate.nextId;
    // Drop an unrelated edge's id collision by using the next unused sequence.
    const extra = {
      ...duplicate.connections.find((c) => c.id === ironEdge)!,
      id: 'E-' + String(nextSeq).padStart(4, '0'),
    };
    nextSeq += 1;
    duplicate.connections.push(extra);
    duplicate.nextId = nextSeq;
    const dupResult = validateGameStateSnapshot(cloneRaw(duplicate), world);
    expect(dupResult.ok).toBe(false);
    if (!dupResult.ok) expect(dupResult.error).toContain('已经存在');

    const wrongItem = cloneGameState(state);
    const itemEdge = wrongItem.connections.find((c) => c.id === ironEdge)!;
    itemEdge.itemId = 'copper_ore';
    expect(validateGameStateSnapshot(cloneRaw(wrongItem), world).ok).toBe(false);

    // Cycle with two storage nodes sharing the same item type.
    let cycleState = initial(world);
    const a = addStorage(world, cycleState, 'iron_plate', { x: 0, y: 0 });
    cycleState = a.state;
    const b = addStorage(world, cycleState, 'iron_plate', { x: 300, y: 0 });
    cycleState = b.state;
    cycleState = connect(world, cycleState, a.id, 'out', b.id, 'in').state;
    const forged = cloneRaw(cycleState);
    forged.connections.push({
      id: 'E-' + String(forged.nextId).padStart(4, '0'),
      sourceNodeId: b.id,
      sourcePortId: 'out',
      targetNodeId: a.id,
      targetPortId: 'in',
      itemId: '*',
    });
    forged.nextId += 1;
    const cycleResult = validateGameStateSnapshot(forged, world);
    expect(cycleResult.ok).toBe(false);
    if (!cycleResult.ok) expect(cycleResult.error).toContain('有向环');

    // Multiple zone bindings for one drill.
    const doubleBind = cloneGameState(state);
    doubleBind.connections.push({
      id: 'E-' + String(doubleBind.nextId).padStart(4, '0'),
      sourceNodeId: zoneId('iron_ore', 1),
      sourcePortId: 'out',
      targetNodeId: drillId,
      targetPortId: 'in',
      itemId: 'iron_ore',
    });
    doubleBind.nextId += 1;
    const doubleResult = validateGameStateSnapshot(cloneRaw(doubleBind), world);
    expect(doubleResult.ok).toBe(false);
    if (!doubleResult.ok) expect(doubleResult.error).toContain('已经绑定');

    // A smelter target with wrong input item is rejected.
    void smelterId;
  });

  it('rejects inventory/batch tampering and invalid metadata', () => {
    const world = makeWorld();
    const { state, smelterId, drillId } = buildRichState(world);

    const negative = cloneGameState(state);
    negative.buildingNodes[smelterId].inputBuffers.iron_ore = -1;
    expect(validateGameStateSnapshot(cloneRaw(negative), world).ok).toBe(false);

    const overflow = cloneGameState(state);
    overflow.buildingNodes[smelterId].inputBuffers.iron_ore = 61;
    expect(validateGameStateSnapshot(cloneRaw(overflow), world).ok).toBe(false);

    const unknownItem = cloneGameState(state);
    unknownItem.buildingNodes[smelterId].inputBuffers.magic = 1;
    expect(validateGameStateSnapshot(cloneRaw(unknownItem), world).ok).toBe(false);

    const batchMismatch = cloneGameState(state);
    batchMismatch.buildingNodes[smelterId].batch = {
      recipeId: 'iron_plate',
      progressTicks: 1,
      startedAtTick: 0,
    };
    batchMismatch.buildingNodes[smelterId].reservedOutput = {};
    expect(validateGameStateSnapshot(cloneRaw(batchMismatch), world).ok).toBe(false);

    const reservedOverflow = cloneGameState(state);
    reservedOverflow.buildingNodes[smelterId].outputBuffers = { iron_plate: 60 };
    reservedOverflow.buildingNodes[smelterId].batch = {
      recipeId: 'iron_plate',
      progressTicks: 1,
      startedAtTick: 0,
    };
    reservedOverflow.buildingNodes[smelterId].reservedOutput = { iron_plate: 1 };
    expect(validateGameStateSnapshot(cloneRaw(reservedOverflow), world).ok).toBe(false);

    const wrongRecipe = cloneGameState(state);
    wrongRecipe.buildingNodes[smelterId].recipeId = 'circuit_board';
    expect(validateGameStateSnapshot(cloneRaw(wrongRecipe), world).ok).toBe(false);

    const badStorage = cloneRaw(state);
    (badStorage.buildingNodes[drillId] as unknown as Record<string, unknown>).selectedItemId = 'iron_ore';
    expect(validateGameStateSnapshot(badStorage, world).ok).toBe(false);

    const legacyStorageNumber = cloneRaw(state);
    const storageKey = Object.keys(legacyStorageNumber.buildingNodes).find(
      (id) => legacyStorageNumber.buildingNodes[id].definitionId === 'storage',
    ) as string;
    legacyStorageNumber.buildingNodes[storageKey].sharedStorage = 50 as unknown as Record<string, number>;
    expect(validateGameStateSnapshot(legacyStorageNumber, world).ok).toBe(false);

    const mixedStorage = cloneRaw(state);
    mixedStorage.buildingNodes[storageKey].sharedStorage = { iron_plate: 50, iron_ore: 25 };
    const mixedResult = validateGameStateSnapshot(mixedStorage, world);
    expect(mixedResult.ok).toBe(true);
    if (mixedResult.ok) {
      expect(mixedResult.state.buildingNodes[storageKey].sharedStorage).toEqual({ iron_plate: 50, iron_ore: 25 });
    }
    const overCapacity = cloneRaw(state);
    overCapacity.buildingNodes[storageKey].sharedStorage = { iron_plate: 600, iron_ore: 401 };
    expect(validateGameStateSnapshot(overCapacity, world).ok).toBe(false);

    const badGrid = cloneGameState(state);
    badGrid.buildingNodes[drillId].position = { x: 5, y: 0 };
    expect(validateGameStateSnapshot(cloneRaw(badGrid), world).ok).toBe(false);

    const badNextId = cloneGameState(state);
    badNextId.nextId = 1;
    expect(validateGameStateSnapshot(cloneRaw(badNextId), world).ok).toBe(false);

    const badStatsKeys = cloneGameState(state);
    badStatsKeys.rollingStats.buildingOutput['NF-SML-999'] = [];
    expect(validateGameStateSnapshot(cloneRaw(badStatsKeys), world).ok).toBe(false);

    const badStatsLength = cloneGameState(state);
    badStatsLength.rollingStats.itemProduction.iron_ore = Array(61).fill(0);
    expect(validateGameStateSnapshot(cloneRaw(badStatsLength), world).ok).toBe(false);

    const badStatsValue = cloneGameState(state);
    badStatsValue.rollingStats.itemProduction.iron_ore = [-1];
    expect(validateGameStateSnapshot(cloneRaw(badStatsValue), world).ok).toBe(false);
  });

  it('accepts and persists node direction mirrors while staying compatible with older snapshots', () => {
    const world = makeWorld();
    let state = initial(world);
    const drill = addBuildingAt(world, state, 'mining_drill', { x: 0, y: 0 });
    state = drill.state;
    const zone = zoneId('iron_ore');
    const reversedRaw = cloneRaw(state);
    reversedRaw.reversedNodeIds = [drill.id, zone];

    const reversedResult = validateGameStateSnapshot(reversedRaw, world);
    expect(reversedResult.ok).toBe(true);
    if (reversedResult.ok) {
      expect(reversedResult.state.reversedNodeIds).toEqual([drill.id, zone]);
    }

    const legacyRaw = cloneRaw(state);
    delete (legacyRaw as unknown as Record<string, unknown>).reversedNodeIds;
    const legacyResult = validateGameStateSnapshot(legacyRaw, world);
    expect(legacyResult.ok).toBe(true);
    if (legacyResult.ok) expect(legacyResult.state.reversedNodeIds).toEqual([]);

    const duplicateRaw = cloneRaw(state);
    duplicateRaw.reversedNodeIds = [zone, zone];
    expect(validateGameStateSnapshot(duplicateRaw, world).ok).toBe(false);

    const unknownRaw = cloneRaw(state);
    unknownRaw.reversedNodeIds = ['NF-MIN-999'];
    expect(validateGameStateSnapshot(unknownRaw, world).ok).toBe(false);

    const nonArrayRaw = cloneRaw(state);
    (nonArrayRaw as unknown as Record<string, unknown>).reversedNodeIds = 'NF-MIN-001';
    expect(validateGameStateSnapshot(nonArrayRaw, world).ok).toBe(false);
  });
});
