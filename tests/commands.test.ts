import { describe, expect, it } from 'vitest';
import {
  addBuilding,
  addConnection,
  applyMiningBinding,
  applyNodeDirectionToggle,
  applyRecipeChange,
  deleteBuildingsAndConnections,
  getDeleteConflict,
  getMiningBindingConflict,
  getRecipeChangeConflict,
  moveBuilding,
  removeConnections,
  setBuildingEnabled,
  setPlaySpeed,
} from '../src/domain/commands';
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

describe('editing commands', () => {
  it('adds and moves buildings with grid snapping without mutating the input', () => {
    const world = makeWorld();
    const base = initial(world);
    const added = addBuilding(base, 'smelter', { x: 13, y: 29 });
    expect(added.building.id).toBe('NF-SML-001');
    expect(added.building.position).toEqual({ x: 20, y: 20 });
    expect(base.buildingNodes).toEqual({});
    expect(added.state.nextId).toBe(2);
    const moved = moveBuilding(added.state, added.building.id, { x: 109, y: -9 });
    expect(moved.buildingNodes[added.building.id].position).toEqual({ x: 100, y: 0 });
    expect(added.state.buildingNodes[added.building.id].position).toEqual({ x: 20, y: 20 });
    expect(moveBuilding(moved, 'unknown', { x: 0, y: 0 })).toBe(moved);
    expect(setBuildingEnabled(moved, added.building.id, false).buildingNodes[added.building.id].enabled).toBe(false);
    expect(setPlaySpeed(moved, 0).playSpeed).toBe(0);
    expect(setPlaySpeed(moved, 7 as never)).toBe(moved);
  });

  it('reports and applies recipe changes with incompatible connections, inventory and batch loss', () => {
    const world = makeWorld();
    let state = initial(world);
    const drill = addBuildingAt(world, state, 'mining_drill', { x: 0, y: 0 });
    state = drill.state;
    state = connect(world, state, zoneId('iron_ore'), 'out', drill.id, 'in').state;
    const smelter = addRecipeBuilding(world, state, 'smelter', 'iron_plate', { x: 300, y: 0 });
    state = smelter.state;
    const edge = connect(world, state, drill.id, 'out', smelter.id, 'in:iron_ore');
    state = edge.state;

    // An unconnected empty machine can switch recipes without any conflict.
    const emptySmelter = addRecipeBuilding(world, initial(world), 'smelter', 'iron_plate', { x: 0, y: 0 });
    expect(getRecipeChangeConflict(world, emptySmelter.state, emptySmelter.id, 'copper_plate')).toBeNull();

    state = cloneGameState(state);
    const building = state.buildingNodes[smelter.id];
    building.inputBuffers = { iron_ore: 2 };
    building.outputBuffers = { iron_plate: 3 };
    building.batch = { recipeId: 'iron_plate', progressTicks: 1, startedAtTick: 0 };
    building.reservedOutput = { iron_plate: 1 };

    const conflict = getRecipeChangeConflict(world, state, smelter.id, 'copper_plate');
    expect(conflict).not.toBeNull();
    expect(conflict?.kind).toBe('recipe');
    expect(conflict?.connectionIds).toEqual([edge.edgeId]);
    expect(conflict?.discardedInventory).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ itemId: 'iron_ore', qty: 2 }),
        expect.objectContaining({ itemId: 'iron_plate', qty: 3 }),
      ]),
    );
    expect(conflict?.cancelsBatch?.recipeId).toBe('iron_plate');
    expect(conflict?.lines.some((line) => line.includes('取消进行中的'))).toBe(true);

    const next = applyRecipeChange(state, smelter.id, 'copper_plate');
    const updated = next.buildingNodes[smelter.id];
    expect(updated.recipeId).toBe('copper_plate');
    expect(updated.batch).toBeUndefined();
    expect(updated.reservedOutput).toEqual({});
    expect(updated.inputBuffers).toEqual({ copper_ore: 0 });
    expect(updated.outputBuffers).toEqual({ copper_plate: 0 });
    expect(next.connections.some((connection) => connection.id === edge.edgeId)).toBe(false);
    expect(next.rollingStats.edgeTransfers[edge.edgeId]).toBeUndefined();
    // Input state was not mutated.
    expect(state.buildingNodes[smelter.id].recipeId).toBe('iron_plate');
    expect(state.buildingNodes[smelter.id].inputBuffers.iron_ore).toBe(2);
    expect(getRecipeChangeConflict(world, state, smelter.id, 'iron_plate')).toBeNull();
    expect(applyRecipeChange(state, smelter.id, 'copper_plate').buildingNodes[smelter.id].recipeId).toBe('copper_plate');
  });

  it('keeps mixed warehouse stock and lists every item when deleting it', () => {
    const world = makeWorld();
    let state = initial(world);
    const storage = addStorage(world, state, 'iron_ore', { x: 0, y: 0 });
    state = storage.state;
    const storage2 = addStorage(world, state, 'copper_ore', { x: 300, y: 0 });
    state = storage2.state;
    const outgoing = connect(world, state, storage.id, 'out', storage2.id, 'in');
    state = outgoing.state;
    state = cloneGameState(state);
    state.buildingNodes[storage.id].sharedStorage = { iron_ore: 25, copper_ore: 9 };

    const conflict = getDeleteConflict(world, state, [storage.id], []);
    expect(conflict?.discardedInventory).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ itemId: 'iron_ore', qty: 25 }),
        expect.objectContaining({ itemId: 'copper_ore', qty: 9 }),
      ]),
    );
    expect(conflict?.connectionIds).toEqual([outgoing.edgeId]);

    const next = deleteBuildingsAndConnections(world, state, [storage.id], []);
    expect(next.buildingNodes[storage.id]).toBeUndefined();
    expect(next.connections).toHaveLength(0);
    expect(state.buildingNodes[storage.id].sharedStorage).toEqual({ iron_ore: 25, copper_ore: 9 });
  });

  it('changes mining binding, preserving compatible output or clearing incompatible stock', () => {
    const world = makeWorld();
    let state = initial(world);
    const drill = addBuildingAt(world, state, 'mining_drill', { x: 0, y: 0 });
    state = drill.state;
    const initialBinding = connect(world, state, zoneId('iron_ore', 0), 'out', drill.id, 'in');
    state = initialBinding.state;
    const smelter = addRecipeBuilding(world, state, 'smelter', 'iron_plate', { x: 300, y: 0 });
    state = smelter.state;
    const outgoing = connect(world, state, drill.id, 'out', smelter.id, 'in:iron_ore');
    state = outgoing.state;
    state = cloneGameState(state);
    state.buildingNodes[drill.id].outputBuffers = { iron_ore: 5 };
    state.buildingNodes[drill.id].extractionRemainder = 17;

    // Same ore, different zone: only the binding edge is replaced.
    const sameOreConflict = getMiningBindingConflict(world, state, drill.id, zoneId('iron_ore', 1));
    expect(sameOreConflict?.connectionIds).toEqual([initialBinding.edgeId]);
    expect(sameOreConflict?.discardedInventory).toEqual([]);
    const sameOre = applyMiningBinding(world, state, drill.id, zoneId('iron_ore', 1));
    expect(sameOre.connections.some((c) => c.id === initialBinding.edgeId)).toBe(false);
    expect(sameOre.connections.some((c) => c.id === outgoing.edgeId)).toBe(true);
    expect(sameOre.buildingNodes[drill.id].outputBuffers.iron_ore).toBe(5);
    expect(sameOre.buildingNodes[drill.id].extractionRemainder).toBe(17);
    expect(getMiningBindingConflict(world, sameOre, drill.id, zoneId('iron_ore', 1))).toBeNull();

    // Different ore: outgoing edges and output cache are discarded.
    const otherOreConflict = getMiningBindingConflict(world, state, drill.id, zoneId('copper_ore', 0));
    expect(otherOreConflict?.connectionIds).toEqual(
      expect.arrayContaining([initialBinding.edgeId, outgoing.edgeId]),
    );
    expect(otherOreConflict?.discardedInventory).toEqual([
      expect.objectContaining({ itemId: 'iron_ore', qty: 5 }),
    ]);
    const otherOre = applyMiningBinding(world, state, drill.id, zoneId('copper_ore', 0));
    expect(otherOre.buildingNodes[drill.id].outputBuffers).toEqual({});
    expect(otherOre.buildingNodes[drill.id].extractionRemainder).toBe(0);
    expect(otherOre.connections.some((c) => c.id === outgoing.edgeId)).toBe(false);
    expect(otherOre.connections.some((c) => c.sourceNodeId === zoneId('copper_ore', 0) && c.targetNodeId === drill.id)).toBe(true);
    expect(state.connections).toHaveLength(2);
  });

  it('describes and removes selected buildings/edges with lost inventory, cleaning stats', () => {
    const world = makeWorld();
    let state = initial(world);
    const drill = addBuildingAt(world, state, 'mining_drill', { x: 0, y: 0 });
    state = drill.state;
    state = connect(world, state, zoneId('iron_ore'), 'out', drill.id, 'in').state;
    const storage = addStorage(world, state, 'iron_ore', { x: 300, y: 0 });
    state = storage.state;
    const edge = connect(world, state, drill.id, 'out', storage.id, 'in');
    state = edge.state;
    state = cloneGameState(state);
    state.buildingNodes[drill.id].outputBuffers = { iron_ore: 4 };
    state.buildingNodes[storage.id].sharedStorage = { iron_ore: 7, copper_ore: 3 };
    state.rollingStats.buildingOutput[drill.id] = [0, 1, 2];
    state.rollingStats.edgeTransfers[edge.edgeId] = [0, 1];

    const conflict = getDeleteConflict(world, state, [drill.id], []);
    expect(conflict?.kind).toBe('delete');
    expect(conflict?.connectionIds).toEqual(expect.arrayContaining([edge.edgeId]));
    expect(conflict?.discardedInventory).toEqual(
      expect.arrayContaining([expect.objectContaining({ itemId: 'iron_ore', qty: 4 })]),
    );
    expect(conflict?.lines.some((line) => line.includes('拆除建筑'))).toBe(true);

    const next = deleteBuildingsAndConnections(world, state, [drill.id], []);
    expect(next.buildingNodes[drill.id]).toBeUndefined();
    expect(next.buildingNodes[storage.id]).toBeDefined();
    expect(next.connections).toHaveLength(0);
    expect(next.rollingStats.buildingOutput[drill.id]).toBeUndefined();
    expect(next.rollingStats.edgeTransfers[edge.edgeId]).toBeUndefined();
    // Resource zones can never be removed.
    expect(deleteBuildingsAndConnections(world, next, [zoneId('iron_ore')], [])).toBe(next);
    expect(getDeleteConflict(world, next, [zoneId('iron_ore')], [])).toBeNull();

    // Deleting only a mining binding edge clears the orphaned drill buffer.
    const fresh = initial(world);
    const d2 = addBuildingAt(world, fresh, 'mining_drill', { x: 0, y: 0 });
    let s2 = connect(world, d2.state, zoneId('iron_ore'), 'out', d2.id, 'in').state;
    s2 = cloneGameState(s2);
    s2.buildingNodes[d2.id].outputBuffers = { iron_ore: 6 };
    const bindingEdge = s2.connections[0];
    const edgeConflict = getDeleteConflict(world, s2, [], [bindingEdge.id]);
    expect(edgeConflict?.discardedInventory).toEqual([
      expect.objectContaining({ itemId: 'iron_ore', qty: 6 }),
    ]);
    const afterEdgeDelete = removeConnections(world, s2, [bindingEdge.id]);
    expect(afterEdgeDelete.connections).toHaveLength(0);
    expect(afterEdgeDelete.buildingNodes[d2.id].outputBuffers).toEqual({});
  });

  it('keeps addConnection failures side-effect free', () => {
    const world = makeWorld();
    const state = initial(world);
    const result = addConnection(world, state, {
      sourceNodeId: zoneId('iron_ore'),
      sourcePortId: 'out',
      targetNodeId: zoneId('copper_ore'),
      targetPortId: 'out',
    });
    expect(result.ok).toBe(false);
    expect(state.connections).toEqual([]);
    expect(state.nextId).toBe(1);
  });

  it('toggles the layout-only node mirror and cleans reversed ids when a building is deleted', () => {
    const world = makeWorld();
    let state = initial(world);
    const drill = addBuildingAt(world, state, 'mining_drill', { x: 0, y: 0 });
    state = drill.state;
    state = connect(world, state, zoneId('iron_ore'), 'out', drill.id, 'in').state;
    expect(state.reversedNodeIds).toEqual([]);

    const reversedDrill = applyNodeDirectionToggle(state, drill.id);
    expect(reversedDrill.reversedNodeIds).toEqual([drill.id]);
    expect(reversedDrill.connections).toEqual(state.connections);
    expect(reversedDrill.buildingNodes).toEqual(state.buildingNodes);
    expect(state.reversedNodeIds).toEqual([]);

    const reversedBoth = applyNodeDirectionToggle(reversedDrill, zoneId('iron_ore'));
    expect(reversedBoth.reversedNodeIds).toEqual([drill.id, zoneId('iron_ore')]);
    const restoredDrill = applyNodeDirectionToggle(reversedBoth, drill.id);
    expect(restoredDrill.reversedNodeIds).toEqual([zoneId('iron_ore')]);
    const restoredZone = applyNodeDirectionToggle(restoredDrill, zoneId('iron_ore'));
    expect(restoredZone.reversedNodeIds).toEqual([]);

    const deleted = deleteBuildingsAndConnections(world, reversedBoth, [drill.id], []);
    expect(deleted.reversedNodeIds).toEqual([zoneId('iron_ore')]);
    expect(deleted.connections).toHaveLength(0);
  });
});
