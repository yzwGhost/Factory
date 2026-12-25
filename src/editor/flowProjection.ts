import { MarkerType, type Edge, type Node } from '@xyflow/react';
import type { GameState, WorldDefinition } from '../domain/types';

export type FactoryNodeData =
  | { kind: 'resource'; zoneId: string }
  | { kind: 'building'; buildingId: string };

export type FactoryNode = Node<FactoryNodeData, 'resource' | 'building'>;

export interface FactoryEdgeData {
  edgeId: string;
  itemId: string;
  [key: string]: unknown;
}

export type FactoryEdge = Edge<FactoryEdgeData, 'factory'>;

export function buildFlowNodes(
  world: WorldDefinition,
  state: GameState,
  selectedIds: readonly string[] = [],
): FactoryNode[] {
  const selected = new Set(selectedIds);
  const resourceNodes: FactoryNode[] = world.resourceZoneNodes.map((zone) => ({
    id: zone.id,
    type: 'resource',
    position: { x: zone.position.x, y: zone.position.y },
    data: { kind: 'resource', zoneId: zone.id },
    draggable: false,
    selectable: true,
    selected: selected.has(zone.id),
  }));
  const buildingNodes: FactoryNode[] = Object.values(state.buildingNodes).map((building) => ({
    id: building.id,
    type: 'building',
    position: { x: building.position.x, y: building.position.y },
    data: { kind: 'building', buildingId: building.id },
    draggable: true,
    selectable: true,
    selected: selected.has(building.id),
  }));
  return [...resourceNodes, ...buildingNodes];
}

export function buildFlowEdges(
  state: GameState,
  selectedIds: readonly string[] = [],
): FactoryEdge[] {
  const selected = new Set(selectedIds);
  return state.connections.map((connection) => ({
    id: connection.id,
    source: connection.sourceNodeId,
    target: connection.targetNodeId,
    sourceHandle: connection.sourcePortId,
    targetHandle: connection.targetPortId,
    type: 'factory',
    data: { edgeId: connection.id, itemId: connection.itemId },
    selected: selected.has(connection.id),
    selectable: true,
    markerEnd: {
      type: MarkerType.ArrowClosed,
      width: 16,
      height: 16,
      color: '#70899b',
    },
  }));
}
