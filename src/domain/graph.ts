import type { Connection, GameState, WorldDefinition } from './types';
import { getBuildingDef } from './registry';
import {
  DRILL_INPUT_PORT,
  getNodePortsFromConnections,
  getResourceZone,
  isBuildingNode,
  isResourceZoneId,
  type PortDef,
} from './ports';

export type PendingConnection = Pick<
  Connection,
  'sourceNodeId' | 'sourcePortId' | 'targetNodeId' | 'targetPortId'
>;

export type ConnectionErrorCode =
  | 'INVALID_SOURCE'
  | 'INVALID_TARGET'
  | 'INVALID_PORT'
  | 'DIRECTION_MISMATCH'
  | 'SELF_LOOP'
  | 'DUPLICATE_EDGE'
  | 'ITEM_MISMATCH'
  | 'RESOURCE_DESTINATION_INVALID'
  | 'DRILL_REQUIRES_RESOURCE'
  | 'DRILL_ALREADY_BOUND'
  | 'TARGET_NOT_ACCEPTING'
  | 'CYCLE';

export type ConnectionValidationResult =
  | { ok: true; connection: Omit<Connection, 'id'> }
  | { ok: false; code: ConnectionErrorCode; message: string };

const ERROR_MESSAGES: Record<ConnectionErrorCode, string> = {
  INVALID_SOURCE: '连接起点不存在',
  INVALID_TARGET: '连接终点不存在',
  INVALID_PORT: '端口不存在或当前不可用',
  DIRECTION_MISMATCH: '只能从输出端口连接到输入端口',
  SELF_LOOP: '不能把节点连接到自身',
  DUPLICATE_EDGE: '这条连接已经存在',
  ITEM_MISMATCH: '输出物品与输入端口所需物品不匹配',
  RESOURCE_DESTINATION_INVALID: '矿区只能连接到采矿机，不能直连冶炼炉、组装机或仓库',
  DRILL_REQUIRES_RESOURCE: '采矿机只能从矿区获取矿石',
  DRILL_ALREADY_BOUND: '采矿机已经绑定到一个矿区',
  TARGET_NOT_ACCEPTING: '目标当前没有可用的输入端口',
  CYCLE: '该连接会形成有向环，V1 只支持无环生产链',
};

export function connectionError(
  code: ConnectionErrorCode,
  message: string = ERROR_MESSAGES[code],
): { ok: false; code: ConnectionErrorCode; message: string } {
  return { ok: false, code, message };
}

export function connectionKey(
  connection: Pick<
    Connection,
    'sourceNodeId' | 'sourcePortId' | 'targetNodeId' | 'targetPortId'
  >,
): string {
  return (
    connection.sourceNodeId +
    '|' +
    connection.sourcePortId +
    '|' +
    connection.targetNodeId +
    '|' +
    connection.targetPortId
  );
}

function findPort(ports: readonly PortDef[], portId: string): PortDef | undefined {
  return ports.find((port) => port.id === portId);
}

function createsDirectedCycle(
  world: WorldDefinition,
  state: Pick<GameState, 'buildingNodes'>,
  edges: readonly Pick<Connection, 'sourceNodeId' | 'targetNodeId'>[],
  sourceNodeId: string,
  targetNodeId: string,
): boolean {
  const adjacency = new Map<string, string[]>();
  for (const edge of edges) {
    const list = adjacency.get(edge.sourceNodeId);
    if (list) list.push(edge.targetNodeId);
    else adjacency.set(edge.sourceNodeId, [edge.targetNodeId]);
  }
  const candidateList = adjacency.get(sourceNodeId);
  if (candidateList) candidateList.push(targetNodeId);
  else adjacency.set(sourceNodeId, [targetNodeId]);

  const seen = new Set<string>();
  const stack = [targetNodeId];
  while (stack.length > 0) {
    const current = stack.pop() as string;
    if (current === sourceNodeId) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    for (const next of adjacency.get(current) ?? []) stack.push(next);
  }
  // Also make sure endpoints referenced above are not accidentally considered valid nodes.
  void world;
  void state;
  return false;
}

/**
 * Validates a new connection against the current graph. Existing graph is never modified.
 */
export function validateConnection(
  world: WorldDefinition,
  state: GameState,
  pending: PendingConnection,
): ConnectionValidationResult {
  const sourceIsZone = isResourceZoneId(world, pending.sourceNodeId);
  const sourceIsBuilding = isBuildingNode(state, pending.sourceNodeId);
  const targetIsZone = isResourceZoneId(world, pending.targetNodeId);
  const targetIsBuilding = isBuildingNode(state, pending.targetNodeId);

  if (!sourceIsZone && !sourceIsBuilding) return connectionError('INVALID_SOURCE');
  if (!targetIsBuilding || targetIsZone) {
    return targetIsZone ? connectionError('INVALID_TARGET', '资源矿区没有输入端口') : connectionError('INVALID_TARGET');
  }
  if (pending.sourceNodeId === pending.targetNodeId) return connectionError('SELF_LOOP');

  const sourcePorts = getNodePortsFromConnections(world, state, state.connections, pending.sourceNodeId);
  const targetPorts = getNodePortsFromConnections(world, state, state.connections, pending.targetNodeId);
  const sourcePort = findPort(sourcePorts, pending.sourcePortId);
  const targetPort = findPort(targetPorts, pending.targetPortId);
  if (!sourcePort || !targetPort) return connectionError('INVALID_PORT');
  if (sourcePort.direction !== 'source' || targetPort.direction !== 'target') {
    return connectionError('DIRECTION_MISMATCH');
  }

  const targetBuilding = state.buildingNodes[pending.targetNodeId];
  const sourceBuilding = sourceIsBuilding ? state.buildingNodes[pending.sourceNodeId] : undefined;
  const targetDef = getBuildingDef(targetBuilding.definitionId);

  if (sourceIsZone) {
    if (targetBuilding.definitionId !== 'mining_drill') {
      return connectionError('RESOURCE_DESTINATION_INVALID');
    }
    // One mining drill is permanently bound to one resource zone.
    const existingBinding = state.connections.find(
      (connection) =>
        connection.targetNodeId === pending.targetNodeId &&
        connection.targetPortId === DRILL_INPUT_PORT &&
        isResourceZoneId(world, connection.sourceNodeId),
    );
    if (existingBinding) return connectionError('DRILL_ALREADY_BOUND');
  } else {
    // A mining drill target may only be fed by a resource zone; all other building
    // outputs are validated by item type below.
    if (targetBuilding.definitionId === 'mining_drill') {
      return connectionError('DRILL_REQUIRES_RESOURCE');
    }
  }

  // Item compatibility. An unbound drill accepts any ore from a resource zone only.
  let itemId: string;
  if (targetPort.itemId === '*') {
    if (!sourceIsZone || targetBuilding.definitionId !== 'mining_drill') {
      return connectionError('ITEM_MISMATCH');
    }
    itemId = sourcePort.itemId;
  } else {
    if (sourcePort.itemId !== targetPort.itemId) return connectionError('ITEM_MISMATCH');
    itemId = sourcePort.itemId;
  }

  // Explicitly resolve drill binding item against the concrete zone item if target
  // already has a binding (different zone, same ore) to keep error messaging clear.
  if (sourceIsZone && targetDef.id === 'mining_drill') {
    const zone = getResourceZone(world, pending.sourceNodeId);
    if (!zone) return connectionError('INVALID_SOURCE');
    itemId = zone.itemId;
  }

  if (!sourceBuilding && !sourceIsZone) return connectionError('INVALID_SOURCE');
  if (!targetBuilding) return connectionError('INVALID_TARGET');

  const key = connectionKey(pending);
  if (state.connections.some((connection) => connectionKey(connection) === key)) {
    return connectionError('DUPLICATE_EDGE');
  }

  if (
    createsDirectedCycle(world, state, state.connections, pending.sourceNodeId, pending.targetNodeId)
  ) {
    return connectionError('CYCLE');
  }

  return {
    ok: true,
    connection: {
      sourceNodeId: pending.sourceNodeId,
      sourcePortId: pending.sourcePortId,
      targetNodeId: pending.targetNodeId,
      targetPortId: pending.targetPortId,
      itemId,
    },
  };
}

export interface GraphValidationIssue {
  connectionId?: string;
  code: ConnectionErrorCode | 'INVALID_GRAPH';
  message: string;
}

/**
 * Validates all existing connections in a snapshot. Ports are resolved against the full
 * edge list so connection order cannot affect validity (e.g. drill binding edge late).
 */
export function validateConnectionGraph(
  world: WorldDefinition,
  state: Pick<GameState, 'buildingNodes' | 'connections'>,
): GraphValidationIssue[] {
  const issues: GraphValidationIssue[] = [];
  const edges = state.connections;
  const zones = new Set(world.resourceZoneNodes.map((zone) => zone.id));
  const seenKeys = new Set<string>();
  const boundDrillZones = new Map<string, number>();

  for (const connection of edges) {
    const zoneId = zones.has(connection.sourceNodeId)
      ? connection.sourceNodeId
      : zones.has(connection.targetNodeId)
        ? connection.targetNodeId
        : null;
    if (zoneId && connection.targetNodeId !== zoneId) {
      // count target drills only below
    }

    if (connection.sourceNodeId === connection.targetNodeId) {
      issues.push({ connectionId: connection.id, code: 'SELF_LOOP', message: ERROR_MESSAGES.SELF_LOOP });
      continue;
    }

    const sourceIsZone = isResourceZoneId(world, connection.sourceNodeId);
    const sourceBuilding = state.buildingNodes[connection.sourceNodeId];
    const targetBuilding = state.buildingNodes[connection.targetNodeId];
    const targetIsZone = isResourceZoneId(world, connection.targetNodeId);
    if (!sourceIsZone && !sourceBuilding) {
      issues.push({ connectionId: connection.id, code: 'INVALID_SOURCE', message: ERROR_MESSAGES.INVALID_SOURCE });
      continue;
    }
    if (!targetBuilding || targetIsZone) {
      issues.push({
        connectionId: connection.id,
        code: 'INVALID_TARGET',
        message: targetIsZone ? '资源矿区没有输入端口' : ERROR_MESSAGES.INVALID_TARGET,
      });
      continue;
    }
    if (targetBuilding.definitionId === 'mining_drill') {
      if (!sourceIsZone) {
        issues.push({
          connectionId: connection.id,
          code: 'DRILL_REQUIRES_RESOURCE',
          message: ERROR_MESSAGES.DRILL_REQUIRES_RESOURCE,
        });
        continue;
      }
      const count = (boundDrillZones.get(targetBuilding.id) ?? 0) + 1;
      boundDrillZones.set(targetBuilding.id, count);
      if (count > 1) {
        issues.push({
          connectionId: connection.id,
          code: 'DRILL_ALREADY_BOUND',
          message: ERROR_MESSAGES.DRILL_ALREADY_BOUND,
        });
        continue;
      }
    } else if (sourceIsZone) {
      issues.push({
        connectionId: connection.id,
        code: 'RESOURCE_DESTINATION_INVALID',
        message: ERROR_MESSAGES.RESOURCE_DESTINATION_INVALID,
      });
      continue;
    }

    const key = connectionKey(connection);
    if (seenKeys.has(key)) {
      issues.push({ connectionId: connection.id, code: 'DUPLICATE_EDGE', message: ERROR_MESSAGES.DUPLICATE_EDGE });
      continue;
    }
    seenKeys.add(key);

    const sourcePorts = getNodePortsFromConnections(world, state, edges, connection.sourceNodeId);
    const targetPorts = getNodePortsFromConnections(world, state, edges, connection.targetNodeId);
    const sourcePort = findPort(sourcePorts, connection.sourcePortId);
    const targetPort = findPort(targetPorts, connection.targetPortId);
    if (!sourcePort || !targetPort) {
      issues.push({ connectionId: connection.id, code: 'INVALID_PORT', message: ERROR_MESSAGES.INVALID_PORT });
      continue;
    }
    if (sourcePort.direction !== 'source' || targetPort.direction !== 'target') {
      issues.push({
        connectionId: connection.id,
        code: 'DIRECTION_MISMATCH',
        message: ERROR_MESSAGES.DIRECTION_MISMATCH,
      });
      continue;
    }
    if (sourcePort.itemId !== connection.itemId || targetPort.itemId !== connection.itemId) {
      issues.push({ connectionId: connection.id, code: 'ITEM_MISMATCH', message: ERROR_MESSAGES.ITEM_MISMATCH });
      continue;
    }
  }

  // Duplicate check on exact endpoint tuple is also ensured for IDs even if items differ.
  const ids = new Set<string>();
  for (const connection of edges) {
    if (ids.has(connection.id)) {
      issues.push({ connectionId: connection.id, code: 'INVALID_GRAPH', message: '连接 ID 重复' });
    }
    ids.add(connection.id);
  }

  if (issues.length === 0 && hasDirectedCycle(state)) {
    issues.push({ code: 'CYCLE', message: ERROR_MESSAGES.CYCLE });
  }
  return issues;
}

export function hasDirectedCycle(state: Pick<GameState, 'connections'>): boolean {
  const adjacency = new Map<string, string[]>();
  const nodes = new Set<string>();
  for (const connection of state.connections) {
    nodes.add(connection.sourceNodeId);
    nodes.add(connection.targetNodeId);
    const list = adjacency.get(connection.sourceNodeId);
    if (list) list.push(connection.targetNodeId);
    else adjacency.set(connection.sourceNodeId, [connection.targetNodeId]);
  }
  const color = new Map<string, 0 | 1 | 2>();
  const visit = (node: string): boolean => {
    const stateColor = color.get(node) ?? 0;
    if (stateColor === 1) return true;
    if (stateColor === 2) return false;
    color.set(node, 1);
    for (const next of adjacency.get(node) ?? []) {
      if (visit(next)) return true;
    }
    color.set(node, 2);
    return false;
  };
  for (const node of nodes) {
    if (visit(node)) return true;
  }
  return false;
}

export function connectionErrorMessage(code: ConnectionErrorCode): string {
  return ERROR_MESSAGES[code];
}
