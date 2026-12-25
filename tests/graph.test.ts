import { describe, expect, it } from 'vitest';
import { addConnection, applyRecipeChange } from '../src/domain/commands';
import { hasDirectedCycle, validateConnection, validateConnectionGraph } from '../src/domain/graph';
import { getNodePorts } from '../src/domain/ports';
import {
  addBuildingAt,
  addRecipeBuilding,
  addStorage,
  connect,
  initial,
  makeWorld,
  zoneId,
} from './helpers';

describe('connection rules', () => {
  it('rejects resource zones connecting directly to non-drill buildings', () => {
    const world = makeWorld();
    let state = addRecipeBuilding(world, initial(world), 'smelter', 'iron_plate', { x: 0, y: 0 }).state;
    const result = validateConnection(world, state, {
      sourceNodeId: zoneId('iron_ore'),
      sourcePortId: 'out',
      targetNodeId: Object.keys(state.buildingNodes)[0],
      targetPortId: 'in:iron_ore',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('RESOURCE_DESTINATION_INVALID');
  });

  it('only allows output -> input, correct item types, and one zone binding per drill', () => {
    const world = makeWorld();
    let state = initial(world);
    const drill = addBuildingAt(world, state, 'mining_drill', { x: 0, y: 0 });
    state = drill.state;
    const ironSmelter = addRecipeBuilding(world, state, 'smelter', 'iron_plate', { x: 300, y: 0 });
    state = ironSmelter.state;
    const copperSmelter = addRecipeBuilding(world, state, 'smelter', 'copper_plate', { x: 300, y: 200 });
    state = copperSmelter.state;

    // Unbound drill has no output port yet.
    const unbound = validateConnection(world, state, {
      sourceNodeId: drill.id,
      sourcePortId: 'out',
      targetNodeId: ironSmelter.id,
      targetPortId: 'in:iron_ore',
    });
    expect(unbound.ok).toBe(false);
    if (!unbound.ok) expect(unbound.code).toBe('INVALID_PORT');

    // Binding the drill to a zone succeeds and adds the ore output port.
    const linked = connect(world, state, zoneId('iron_ore', 0), 'out', drill.id, 'in');
    state = linked.state;
    const wrongItem = validateConnection(world, state, {
      sourceNodeId: drill.id,
      sourcePortId: 'out',
      targetNodeId: copperSmelter.id,
      targetPortId: 'in:copper_ore',
    });
    expect(wrongItem.ok).toBe(false);
    if (!wrongItem.ok) expect(wrongItem.code).toBe('ITEM_MISMATCH');

    const valid = validateConnection(world, state, {
      sourceNodeId: drill.id,
      sourcePortId: 'out',
      targetNodeId: ironSmelter.id,
      targetPortId: 'in:iron_ore',
    });
    expect(valid.ok).toBe(true);

    const secondBinding = validateConnection(world, state, {
      sourceNodeId: zoneId('iron_ore', 1),
      sourcePortId: 'out',
      targetNodeId: drill.id,
      targetPortId: 'in',
    });
    expect(secondBinding.ok).toBe(false);
    if (!secondBinding.ok) expect(secondBinding.code).toBe('DRILL_ALREADY_BOUND');

    const wrongDrillFeed = validateConnection(world, state, {
      sourceNodeId: ironSmelter.id,
      sourcePortId: 'out:iron_plate',
      targetNodeId: drill.id,
      targetPortId: 'in',
    });
    expect(wrongDrillFeed.ok).toBe(false);
    if (!wrongDrillFeed.ok) expect(wrongDrillFeed.code).toBe('DRILL_REQUIRES_RESOURCE');
  });

  it('rejects duplicate edges, self-loops and directed cycles while preserving the graph', () => {
    const world = makeWorld();
    let state = initial(world);
    const storageA = addStorage(world, state, 'iron_plate', { x: 0, y: 0 });
    state = storageA.state;
    const storageB = addStorage(world, state, 'iron_plate', { x: 200, y: 0 });
    state = storageB.state;
    const edge = connect(world, state, storageA.id, 'out', storageB.id, 'in');
    state = edge.state;

    const duplicate = validateConnection(world, state, {
      sourceNodeId: storageA.id,
      sourcePortId: 'out',
      targetNodeId: storageB.id,
      targetPortId: 'in',
    });
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) expect(duplicate.code).toBe('DUPLICATE_EDGE');

    const self = validateConnection(world, state, {
      sourceNodeId: storageA.id,
      sourcePortId: 'out',
      targetNodeId: storageA.id,
      targetPortId: 'in',
    });
    expect(self.ok).toBe(false);
    if (!self.ok) expect(self.code).toBe('SELF_LOOP');

    const reverse = addConnection(world, state, {
      sourceNodeId: storageB.id,
      sourcePortId: 'out',
      targetNodeId: storageA.id,
      targetPortId: 'in',
    });
    expect(reverse.ok).toBe(false);
    if (!reverse.ok) expect(reverse.code).toBe('CYCLE');
    expect(state.connections).toHaveLength(1);
    expect(hasDirectedCycle(state)).toBe(false);

    const mismatchDirection = validateConnection(world, state, {
      sourceNodeId: storageA.id,
      sourcePortId: 'in',
      targetNodeId: storageB.id,
      targetPortId: 'out',
    });
    expect(mismatchDirection.ok).toBe(false);
    if (!mismatchDirection.ok) {
      expect(['INVALID_PORT', 'DIRECTION_MISMATCH']).toContain(mismatchDirection.code);
    }
  });

  it('validates existing graphs with resolved port bindings regardless of edge order', () => {
    const world = makeWorld();
    let state = initial(world);
    const drill = addBuildingAt(world, state, 'mining_drill', { x: 0, y: 0 });
    state = drill.state;
    const smelter = addRecipeBuilding(world, state, 'smelter', 'iron_plate', { x: 300, y: 0 });
    state = smelter.state;
    // Put an outgoing edge from the drill before the zone binding edge to test resolution.
    const putEdgeFirst = addConnection(world, state, {
      sourceNodeId: drill.id,
      sourcePortId: 'out',
      targetNodeId: smelter.id,
      targetPortId: 'in:iron_ore',
    });
    expect(putEdgeFirst.ok).toBe(false); // unbound port unavailable in command validation
    state = connect(world, state, zoneId('iron_ore'), 'out', drill.id, 'in').state;
    state = connect(world, state, drill.id, 'out', smelter.id, 'in:iron_ore').state;
    // Reorder connections so outgoing appears before binding in the array.
    state = { ...state, connections: [...state.connections].reverse() };
    expect(validateConnectionGraph(world, state)).toEqual([]);

    const twoBindings = {
      ...state,
      connections: [
        ...state.connections,
        {
          id: 'E-9999',
          sourceNodeId: zoneId('iron_ore', 1),
          sourcePortId: 'out',
          targetNodeId: drill.id,
          targetPortId: 'in',
          itemId: 'iron_ore',
        },
      ],
    };
    expect(validateConnectionGraph(world, twoBindings).some((issue) => issue.code === 'DRILL_ALREADY_BOUND')).toBe(true);
  });

  it('supports recipe changes and generic warehouse ports with mixed items', () => {
    const world = makeWorld();
    let state = initial(world);
    const smelter = addRecipeBuilding(world, state, 'smelter', 'iron_plate', { x: 0, y: 0 });
    state = applyRecipeChange(smelter.state, smelter.id, 'copper_plate');
    expect(state.buildingNodes[smelter.id].recipeId).toBe('copper_plate');
    const storage = addStorage(world, state, 'iron_plate', { x: 300, y: 0 });
    state = storage.state;
    // Warehouse -> specific recipe input adopts the target item type.
    const feed = addConnection(world, state, {
      sourceNodeId: storage.id,
      sourcePortId: 'out',
      targetNodeId: smelter.id,
      targetPortId: 'in:copper_ore',
    });
    expect(feed.ok).toBe(true);
    if (feed.ok) expect(feed.connection.itemId).toBe('copper_ore');
    // Two independent input ports on the same smelter accept separate pipes.
    state = connect(world, state, storage.id, 'out:2', smelter.id, 'in:copper_ore:2').state;
    // Generic warehouse -> warehouse carries mixed items ('*').
    const storage2 = addStorage(world, state, 'copper_plate', { x: 600, y: 0 });
    const mixed = addConnection(world, storage2.state, {
      sourceNodeId: storage.id,
      sourcePortId: 'out:3',
      targetNodeId: storage2.id,
      targetPortId: 'in:3',
    });
    expect(mixed.ok).toBe(true);
    if (mixed.ok) expect(mixed.connection.itemId).toBe('*');
  });

  it('exposes four output ports on each resource zone and accepts binding from every side', () => {
    const world = makeWorld();
    let state = initial(world);
    const zone = zoneId('iron_ore');
    const ports = getNodePorts(world, state, zone);
    expect(ports.map((port) => port.id).sort()).toEqual(['out', 'out:bottom', 'out:left', 'out:top']);
    expect(ports.every((port) => port.direction === 'source' && port.itemId === 'iron_ore')).toBe(true);

    for (const port of ports) {
      const added = addBuildingAt(world, state, 'mining_drill', { x: state.nextId * 120, y: 0 });
      state = added.state;
      const result = addConnection(world, state, {
        sourceNodeId: zone,
        sourcePortId: port.id,
        targetNodeId: added.id,
        targetPortId: 'in',
      });
      expect(result.ok, 'resource port ' + port.id).toBe(true);
      if (result.ok) state = result.state;
    }
    expect(state.connections).toHaveLength(4);
    expect(validateConnectionGraph(world, state)).toEqual([]);
  });
});
