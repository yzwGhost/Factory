import { generateWorldDefinition } from '../src/domain/world';
import { createInitialGameState } from '../src/domain/state';
import { addBuilding, addConnection, applyRecipeChange } from '../src/domain/commands';
import type { BuildingType, GameState, Vec2, WorldDefinition } from '../src/domain/types';

export const TEST_SEED = 'node-factory-test-seed-001';

export function makeWorld(seed = TEST_SEED): WorldDefinition {
  return generateWorldDefinition({
    userId: 'user-test',
    seed,
    worldId: 'world-test',
    createdAt: '2026-12-25T00:00:00.000Z',
  });
}

export function initial(world = makeWorld()): GameState {
  return createInitialGameState(world);
}

export function addBuildingAt(
  _world: WorldDefinition,
  state: GameState,
  type: BuildingType,
  position: Vec2,
): { state: GameState; id: string } {
  const result = addBuilding(state, type, position);
  return { state: result.state, id: result.building.id };
}

export function connect(
  world: WorldDefinition,
  state: GameState,
  sourceNodeId: string,
  sourcePortId: string,
  targetNodeId: string,
  targetPortId: string,
): { state: GameState; edgeId: string } {
  const result = addConnection(world, state, { sourceNodeId, sourcePortId, targetNodeId, targetPortId });
  if (!result.ok) throw new Error('test connection failed: ' + result.message);
  return { state: result.state, edgeId: result.connection.id };
}

export function addRecipeBuilding(
  world: WorldDefinition,
  state: GameState,
  type: 'smelter' | 'assembler',
  recipeId: string,
  position: Vec2,
): { state: GameState; id: string } {
  const added = addBuildingAt(world, state, type, position);
  return { state: applyRecipeChange(added.state, added.id, recipeId), id: added.id };
}

export function addStorage(
  world: WorldDefinition,
  state: GameState,
  _itemId: string,
  position: Vec2,
): { state: GameState; id: string } {
  // Warehouses are mixed storage now; the legacy item hint parameter is ignored.
  const added = addBuildingAt(world, state, 'storage', position);
  return { state: added.state, id: added.id };
}

export function zoneId(itemId: string, zoneIndex = 0): string {
  return itemId + ':' + zoneIndex;
}
