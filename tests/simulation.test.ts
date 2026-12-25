import { describe, expect, it } from 'vitest';
import {
  advanceSimulation,
  allocateFairUnits,
  simulateTicks,
  stepSimulation,
} from '../src/simulation/engine';
import { cloneGameState } from '../src/domain/state';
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

function addDrills(
  world: WorldDefinition,
  state: GameState,
  resourceZoneId: string,
  count: number,
  startX = 200,
): { state: GameState; drillIds: string[] } {
  let current = state;
  const drillIds: string[] = [];
  for (let i = 0; i < count; i++) {
    const added = addBuildingAt(world, current, 'mining_drill', {
      x: startX + (i % 4) * 140,
      y: 40 + Math.floor(i / 4) * 140,
    });
    current = added.state;
    const linked = connect(world, current, resourceZoneId, 'out', added.id, 'in');
    current = linked.state;
    drillIds.push(added.id);
  }
  return { state: current, drillIds };
}

function sumHistory(history: readonly number[] | undefined): number {
  return (history ?? []).reduce((sum, value) => sum + value, 0);
}

function assertInventoryBounds(world: WorldDefinition, state: GameState): void {
  for (const building of Object.values(state.buildingNodes)) {
    for (const qty of Object.values(building.inputBuffers)) {
      expect(qty).toBeGreaterThanOrEqual(0);
      expect(qty).toBeLessThanOrEqual(60);
      expect(Number.isInteger(qty)).toBe(true);
    }
    for (const qty of Object.values(building.outputBuffers)) {
      expect(qty).toBeGreaterThanOrEqual(0);
      expect(qty).toBeLessThanOrEqual(60);
      expect(Number.isInteger(qty)).toBe(true);
    }
    for (const [itemId, reserved] of Object.entries(building.reservedOutput)) {
      expect(reserved).toBeGreaterThanOrEqual(0);
      expect((building.outputBuffers[itemId] ?? 0) + reserved).toBeLessThanOrEqual(60);
    }
    if (building.definitionId === 'storage') {
      expect(building.sharedStorage ?? 0).toBeGreaterThanOrEqual(0);
      expect(building.sharedStorage ?? 0).toBeLessThanOrEqual(1000);
    }
    expect(building.extractionRemainder).toBeGreaterThanOrEqual(0);
    expect(building.extractionRemainder).toBeLessThan(60);
  }
  void world;
}

describe('fair integer allocation', () => {
  it('splits equal shares, caps low-demand targets and rotates remainders', () => {
    expect(allocateFairUnits(10, [100, 100], 0)).toEqual([5, 5]);
    expect(allocateFairUnits(10, [3, 100], 0)).toEqual([3, 7]);
    expect(allocateFairUnits(1, [1, 1], 0)).toEqual([1, 0]);
    expect(allocateFairUnits(1, [1, 1], 1)).toEqual([0, 1]);
    expect(allocateFairUnits(240, Array(8).fill(30), 0)).toEqual(Array(8).fill(30));
    const nine = allocateFairUnits(240, Array(9).fill(30), 0);
    expect(nine.reduce((a, b) => a + b, 0)).toBe(240);
    expect(Math.max(...nine) - Math.min(...nine)).toBeLessThanOrEqual(1);
    expect(Math.max(...nine)).toBeLessThanOrEqual(30);
  });
});

describe('mining simulation', () => {
  it('uses a fixed-point accumulator: one drill yields exactly 30 items per 60 ticks at 30/min', () => {
    const world = makeWorld();
    const added = addBuildingAt(world, initial(world), 'mining_drill', { x: 0, y: 0 });
    const linked = connect(world, added.state, zoneId('iron_ore'), 'out', added.id, 'in');
    let state = linked.state;
    for (let tick = 0; tick < 60; tick++) {
      state = stepSimulation(world, state);
    }
    const drill = state.buildingNodes[added.id];
    expect(drill.outputBuffers.iron_ore).toBe(30);
    expect(drill.extractionRemainder).toBe(0);
    expect(sumHistory(state.rollingStats.itemProduction.iron_ore)).toBe(30);
    expect(sumHistory(state.rollingStats.buildingOutput[added.id])).toBe(30);
    expect(state.rollingStats.itemProduction.iron_ore).toHaveLength(60);
    expect(state.gameTick).toBe(60);
    assertInventoryBounds(world, state);
  });

  it('does not produce without a resource zone connection', () => {
    const world = makeWorld();
    const added = addBuildingAt(world, initial(world), 'mining_drill', { x: 0, y: 0 });
    const state = simulateTicks(world, added.state, 60);
    expect(state.buildingNodes[added.id].outputBuffers).toEqual({});
    expect(sumHistory(state.rollingStats.itemProduction.iron_ore)).toBe(0);
    expect(sumHistory(state.rollingStats.buildingOutput[added.id])).toBe(0);
  });

  it('shares one zone budget fairly across 8 and 9 drills without exceeding limits', () => {
    const world = makeWorld();
    const eight = addDrills(world, initial(world), zoneId('iron_ore'), 8);
    let state8 = eight.state;
    for (let tick = 0; tick < 60; tick++) state8 = stepSimulation(world, state8);
    expect(sumHistory(state8.rollingStats.itemProduction.iron_ore)).toBe(240);
    for (const drillId of eight.drillIds) {
      expect(sumHistory(state8.rollingStats.buildingOutput[drillId])).toBe(30);
      expect(state8.buildingNodes[drillId].outputBuffers.iron_ore).toBe(30);
    }

    const nine = addDrills(world, initial(world), zoneId('iron_ore'), 9);
    let state9 = nine.state;
    for (let tick = 0; tick < 60; tick++) state9 = stepSimulation(world, state9);
    const produced9 = sumHistory(state9.rollingStats.itemProduction.iron_ore);
    const remainders9 = nine.drillIds.reduce(
      (sum, drillId) => sum + state9.buildingNodes[drillId].extractionRemainder,
      0,
    );
    // 240 units/tick * 60 ticks = 14,400 units = 240 items; floor per drill leaves <1 item remainders.
    expect(produced9 * 60 + remainders9).toBe(240 * 60);
    expect(remainders9).toBeLessThan(60 * 9);
    for (const drillId of nine.drillIds) {
      const produced = sumHistory(state9.rollingStats.buildingOutput[drillId]);
      expect(produced).toBeGreaterThan(0);
      expect(produced).toBeLessThanOrEqual(30);
    }
    assertInventoryBounds(world, state9);
  });

  it('keeps iron zone A and B supply pools independent (480/min total)', () => {
    const world = makeWorld();
    const first = addDrills(world, initial(world), zoneId('iron_ore', 0), 8, 200);
    const second = addDrills(world, first.state, zoneId('iron_ore', 1), 8, 900);
    let state = second.state;
    for (let tick = 0; tick < 60; tick++) state = stepSimulation(world, state);
    expect(sumHistory(state.rollingStats.itemProduction.iron_ore)).toBe(480);
    const perZone = new Map<string, number>();
    for (const [drillId, drill] of Object.entries(state.buildingNodes)) {
      // derive via binding edges
      const binding = state.connections.find((c) => c.targetNodeId === drillId && c.sourceNodeId.startsWith('iron_ore:'));
      if (!binding) continue;
      perZone.set(binding.sourceNodeId, (perZone.get(binding.sourceNodeId) ?? 0) + (drill.outputBuffers.iron_ore ?? 0));
    }
    expect(perZone.get(zoneId('iron_ore', 0))).toBe(240);
    expect(perZone.get(zoneId('iron_ore', 1))).toBe(240);
  });

  it('stops accumulating when output is full and resumes without a burst', () => {
    const world = makeWorld();
    const added = addBuildingAt(world, initial(world), 'mining_drill', { x: 0, y: 0 });
    const linked = connect(world, added.state, zoneId('iron_ore'), 'out', added.id, 'in');
    let state = linked.state;
    for (let tick = 0; tick < 120; tick++) state = stepSimulation(world, state);
    expect(state.buildingNodes[added.id].outputBuffers.iron_ore).toBe(60);
    expect(state.buildingNodes[added.id].extractionRemainder).toBe(0);
    // The rolling window holds the last 60 ticks; production in ticks 61-120 is 30 items.
    expect(sumHistory(state.rollingStats.itemProduction.iron_ore)).toBe(30);
    for (let tick = 0; tick < 80; tick++) state = stepSimulation(world, state);
    const drill = state.buildingNodes[added.id];
    expect(drill.outputBuffers.iron_ore).toBe(60);
    expect(drill.extractionRemainder).toBe(0);
    expect(sumHistory(state.rollingStats.itemProduction.iron_ore)).toBe(0);
    assertInventoryBounds(world, state);
  });

  it('filters rolling item statistics to the latest 60 ticks', () => {
    const world = makeWorld();
    const added = addBuildingAt(world, initial(world), 'mining_drill', { x: 0, y: 0 });
    const linked = connect(world, added.state, zoneId('iron_ore', 1), 'out', added.id, 'in');
    const state = simulateTicks(world, linked.state, 70);
    expect(state.rollingStats.itemProduction.iron_ore).toHaveLength(60);
    expect(sumHistory(state.rollingStats.itemProduction.iron_ore)).toBe(30);
    expect(state.buildingNodes[added.id].outputBuffers.iron_ore).toBe(35);
  });
});

describe('logistics simulation', () => {
  it('splits source output fairly between two storage targets and rotates remainders', () => {
    const world = makeWorld();
    const drill = addBuildingAt(world, initial(world), 'mining_drill', { x: 0, y: 0 });
    let state = connect(world, drill.state, zoneId('iron_ore'), 'out', drill.id, 'in').state;
    const storage1 = addStorage(world, state, 'iron_ore', { x: 300, y: 0 });
    const storage2 = addStorage(world, storage1.state, 'iron_ore', { x: 300, y: 200 });
    state = connect(world, storage2.state, drill.id, 'out', storage1.id, 'in').state;
    state = connect(world, state, drill.id, 'out', storage2.id, 'in').state;
    state = simulateTicks(world, state, 22);
    const a = state.buildingNodes[storage1.id].sharedStorage ?? 0;
    const b = state.buildingNodes[storage2.id].sharedStorage ?? 0;
    expect(a + b).toBe(10);
    expect(Math.abs(a - b)).toBeLessThanOrEqual(1);
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(0);
    assertInventoryBounds(world, state);
  });

  it('respects shared target capacity across multiple upstream sources', () => {
    const world = makeWorld();
    let state = initial(world);
    const drillA = addBuildingAt(world, state, 'mining_drill', { x: 0, y: 0 });
    state = drillA.state;
    const drillB = addBuildingAt(world, state, 'mining_drill', { x: 0, y: 200 });
    state = drillB.state;
    state = connect(world, state, zoneId('iron_ore'), 'out', drillA.id, 'in').state;
    state = connect(world, state, zoneId('iron_ore'), 'out', drillB.id, 'in').state;
    const smelter = addRecipeBuilding(world, state, 'smelter', 'iron_plate', { x: 300, y: 100 });
    state = smelter.state;
    state = connect(world, state, drillA.id, 'out', smelter.id, 'in:iron_ore').state;
    state = connect(world, state, drillB.id, 'out', smelter.id, 'in:iron_ore').state;

    // Prepare a tick-start state with sources holding stock and target one slot free.
    state = cloneGameState(state);
    state.buildingNodes[drillA.id].outputBuffers = { iron_ore: 5 };
    state.buildingNodes[drillB.id].outputBuffers = { iron_ore: 5 };
    state.buildingNodes[smelter.id].inputBuffers = { iron_ore: 59 };

    const next = stepSimulation(world, state);
    const transfers = next.connections
      .filter((c) => c.targetNodeId === smelter.id)
      .map((c) => next.rollingStats.edgeTransfers[c.id]?.[next.rollingStats.edgeTransfers[c.id].length - 1] ?? 0);
    expect(transfers.reduce((a, b) => a + b, 0)).toBe(1);
    expect(next.buildingNodes[smelter.id].inputBuffers.iron_ore).toBeLessThanOrEqual(60);
    assertInventoryBounds(world, next);
  });

  it('stores storage stock conservatively at capacity', () => {
    const world = makeWorld();
    let state = initial(world);
    const drill = addBuildingAt(world, state, 'mining_drill', { x: 0, y: 0 });
    state = drill.state;
    state = connect(world, state, zoneId('iron_ore'), 'out', drill.id, 'in').state;
    const storage = addStorage(world, state, 'iron_ore', { x: 300, y: 0 });
    state = connect(world, storage.state, drill.id, 'out', storage.id, 'in').state;
    state = cloneGameState(state);
    state.buildingNodes[drill.id].outputBuffers = { iron_ore: 5 };
    state.buildingNodes[storage.id].sharedStorage = 999;
    const next = stepSimulation(world, state);
    expect(next.buildingNodes[storage.id].sharedStorage).toBe(1000);
    const edge = next.connections.find((c) => c.targetNodeId === storage.id)!;
    expect(next.rollingStats.edgeTransfers[edge.id].at(-1)).toBe(1);
    assertInventoryBounds(world, next);
  });
});

describe('processing simulation', () => {
  it('starts a batch only with full inputs and reserved output space, then completes after the period', () => {
    const world = makeWorld();
    let state = initial(world);
    const smelter = addRecipeBuilding(world, state, 'smelter', 'iron_plate', { x: 0, y: 0 });
    state = cloneGameState(smelter.state);
    state.buildingNodes[smelter.id].inputBuffers = { iron_ore: 1 };

    const tick1 = stepSimulation(world, state);
    const building1 = tick1.buildingNodes[smelter.id];
    expect(building1.batch).toEqual({ recipeId: 'iron_plate', progressTicks: 1, startedAtTick: 0 });
    expect(building1.inputBuffers.iron_ore).toBe(0);
    expect(building1.reservedOutput.iron_plate).toBe(1);
    expect(building1.outputBuffers.iron_plate ?? 0).toBe(0);
    expect(building1.enabled).toBe(true);

    const tick2 = stepSimulation(world, tick1);
    const building2 = tick2.buildingNodes[smelter.id];
    expect(building2.batch).toBeUndefined();
    expect(building2.outputBuffers.iron_plate).toBe(1);
    expect(building2.reservedOutput).toEqual({});
    expect(tick2.rollingStats.itemProduction.iron_plate.at(-1)).toBe(1);
    expect(tick2.rollingStats.buildingOutput[smelter.id].at(-1)).toBe(1);
    assertInventoryBounds(world, tick2);
  });

  it('does not start a batch or overfill output when output buffer is full', () => {
    const world = makeWorld();
    let state = initial(world);
    const smelter = addRecipeBuilding(world, state, 'smelter', 'iron_plate', { x: 0, y: 0 });
    state = cloneGameState(smelter.state);
    state.buildingNodes[smelter.id].inputBuffers = { iron_ore: 5 };
    state.buildingNodes[smelter.id].outputBuffers = { iron_plate: 60 };
    const next = stepSimulation(world, state);
    expect(next.buildingNodes[smelter.id].batch).toBeUndefined();
    expect(next.buildingNodes[smelter.id].inputBuffers.iron_ore).toBe(5);
    expect(next.buildingNodes[smelter.id].outputBuffers.iron_plate).toBe(60);
    assertInventoryBounds(world, next);
  });

  it('reserves output capacity at batch start and respects reserved space', () => {
    const world = makeWorld();
    let state = initial(world);
    const smelter = addRecipeBuilding(world, state, 'smelter', 'iron_plate', { x: 0, y: 0 });
    state = cloneGameState(smelter.state);
    state.buildingNodes[smelter.id].inputBuffers = { iron_ore: 5 };
    state.buildingNodes[smelter.id].outputBuffers = { iron_plate: 59 };
    const tick1 = stepSimulation(world, state);
    expect(tick1.buildingNodes[smelter.id].batch?.progressTicks).toBe(1);
    expect(tick1.buildingNodes[smelter.id].reservedOutput.iron_plate).toBe(1);
    expect((tick1.buildingNodes[smelter.id].outputBuffers.iron_plate ?? 0) + (tick1.buildingNodes[smelter.id].reservedOutput.iron_plate ?? 0)).toBe(60);
    const tick2 = stepSimulation(world, tick1);
    expect(tick2.buildingNodes[smelter.id].outputBuffers.iron_plate).toBe(60);
    expect(tick2.buildingNodes[smelter.id].batch).toBeUndefined();
    assertInventoryBounds(world, tick2);
  });

  it('does not advance disabled buildings and keeps their active batch', () => {
    const world = makeWorld();
    let state = initial(world);
    const smelter = addRecipeBuilding(world, state, 'smelter', 'iron_plate', { x: 0, y: 0 });
    state = cloneGameState(smelter.state);
    state.buildingNodes[smelter.id].inputBuffers = { iron_ore: 1 };
    const tick1 = stepSimulation(world, state);
    tick1.buildingNodes[smelter.id].enabled = false;
    const tick2 = stepSimulation(world, tick1);
    expect(tick2.buildingNodes[smelter.id].batch).toEqual(tick1.buildingNodes[smelter.id].batch);
    expect(tick2.buildingNodes[smelter.id].outputBuffers.iron_plate ?? 0).toBe(0);
  });

  it('runs a complete mining -> smelting -> storage chain near theoretical throughput (60/min)', () => {
    const world = makeWorld();
    let state = initial(world);
    const drill1 = addBuildingAt(world, state, 'mining_drill', { x: 0, y: 0 });
    state = connect(world, drill1.state, zoneId('iron_ore'), 'out', drill1.id, 'in').state;
    const drill2 = addBuildingAt(world, state, 'mining_drill', { x: 0, y: 200 });
    state = connect(world, drill2.state, zoneId('iron_ore'), 'out', drill2.id, 'in').state;
    const smelter1 = addRecipeBuilding(world, state, 'smelter', 'iron_plate', { x: 300, y: 0 });
    state = smelter1.state;
    const smelter2 = addRecipeBuilding(world, state, 'smelter', 'iron_plate', { x: 300, y: 200 });
    state = smelter2.state;
    const storage = addStorage(world, state, 'iron_plate', { x: 600, y: 100 });
    state = storage.state;
    state = connect(world, state, drill1.id, 'out', smelter1.id, 'in:iron_ore').state;
    state = connect(world, state, drill2.id, 'out', smelter2.id, 'in:iron_ore').state;
    state = connect(world, state, smelter1.id, 'out:iron_plate', storage.id, 'in').state;
    state = connect(world, state, smelter2.id, 'out:iron_plate', storage.id, 'in').state;

    const finalState = simulateTicks(world, state, 120);
    const rolling = finalState.rollingStats.itemProduction.iron_plate;
    expect(rolling).toHaveLength(60);
    const producedInLastMinute = sumHistory(rolling);
    expect(producedInLastMinute).toBeGreaterThanOrEqual(56);
    expect(producedInLastMinute).toBeLessThanOrEqual(60);
    const stored = finalState.buildingNodes[storage.id].sharedStorage ?? 0;
    expect(stored).toBeGreaterThan(100);
    const rate = (producedInLastMinute / rolling.length) * 60;
    expect(rate).toBeGreaterThan(55);
    expect(rate).toBeLessThanOrEqual(60);
    assertInventoryBounds(world, finalState);
  });

  it('pauses via advanceSimulation without consuming ticks or changing statistics', () => {
    const world = makeWorld();
    const added = addBuildingAt(world, initial(world), 'mining_drill', { x: 0, y: 0 });
    let state = connect(world, added.state, zoneId('iron_ore'), 'out', added.id, 'in').state;
    state = simulateTicks(world, state, 4);
    const paused = { ...state, playSpeed: 0 as const };
    const after = advanceSimulation(world, paused);
    expect(after).toBe(paused);
    expect(after.gameTick).toBe(4);
    expect(after.rollingStats.itemProduction.iron_ore).toEqual(state.rollingStats.itemProduction.iron_ore);
  });

  it('2x speed changes tick frequency, not per-tick rules', () => {
    const world = makeWorld();
    const added = addBuildingAt(world, initial(world), 'mining_drill', { x: 0, y: 0 });
    const base = connect(world, added.state, zoneId('iron_ore'), 'out', added.id, 'in').state;
    let state1: GameState = { ...base, playSpeed: 1 };
    let state2: GameState = { ...base, playSpeed: 2 };
    for (let i = 0; i < 10; i++) {
      state1 = advanceSimulation(world, state1);
      state2 = advanceSimulation(world, state2);
    }
    expect(state2.rollingStats.itemProduction).toEqual(state1.rollingStats.itemProduction);
    expect(state2.buildingNodes[added.id]).toEqual(state1.buildingNodes[added.id]);
    expect(state2.gameTick).toBe(10);
  });
});
