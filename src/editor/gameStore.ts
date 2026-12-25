import { create } from 'zustand';
import type { Edge, Node, OnEdgesChange, OnNodesChange } from '@xyflow/react';
import type {
  BuildingType,
  ChangeConflict,
  GameState,
  PlaySpeed,
  WorldDefinition,
} from '../domain/types';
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
  setBuildingEnabled as setBuildingEnabledCommand,
  setPlaySpeed as setPlaySpeedCommand,
} from '../domain/commands';
import { getRecipeDef, getBuildingDef } from '../domain/registry';
import { isBuildingNode, isResourceZoneId } from '../domain/ports';
import { snapPosition } from '../domain/state';
import { advanceSimulation } from '../simulation/engine';
import type { AccountUser, SaveMeta, VersionConflictDetails } from '../app/api';
import {
  buildFlowEdges,
  buildFlowNodes,
  type FactoryEdge,
  type FactoryNode,
  type FactoryNodeData,
} from './flowProjection';

export type FlowNodeChanges = Parameters<OnNodesChange<FactoryNode>>[0];
export type FlowEdgeChanges = Parameters<OnEdgesChange<FactoryEdge>>[0];

export type SaveStatus = 'idle' | 'dirty' | 'saving' | 'synced' | 'error' | 'conflict';
export type ToastTone = 'info' | 'success' | 'warning' | 'error';

export interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

export type PendingAction =
  | { type: 'delete'; nodeIds: string[]; edgeIds: string[] }
  | { type: 'recipe'; buildingId: string; recipeId: string }
  | { type: 'mining_binding'; drillId: string; zoneId: string };

export interface PendingConfirm {
  conflict: ChangeConflict;
  action: PendingAction;
}

export interface PickerState {
  kind: 'recipe';
  buildingId: string;
}

export interface NodeContextMenuState {
  nodeId: string;
  x: number;
  y: number;
}

export interface ToastPayload {
  tone?: ToastTone;
  message: string;
}

let toastSequence = 1;

function dirtyPatch(state: GameStore): Pick<GameStore, 'dirty' | 'dirtyGeneration' | 'saveStatus' | 'saveError'> {
  const status: SaveStatus =
    state.saveStatus === 'saving'
      ? 'saving'
      : state.saveStatus === 'conflict'
        ? 'conflict'
        : state.saveStatus === 'error'
          ? 'error'
          : 'dirty';
  return {
    dirty: true,
    dirtyGeneration: state.dirtyGeneration + 1,
    saveStatus: status,
    saveError: status === 'error' ? state.saveError : null,
  };
}

function initialSaveStatus(save: SaveMeta): SaveStatus {
  return save.revision > 0 || save.lastSavedAt ? 'synced' : 'idle';
}

export interface GameStore {
  world: WorldDefinition | null;
  gameState: GameState | null;
  account: AccountUser | null;
  flowNodes: FactoryNode[];
  flowEdges: FactoryEdge[];

  buildTool: BuildingType | null;
  selectedNodeIds: string[];
  selectedEdgeIds: string[];
  picker: PickerState | null;
  contextMenu: NodeContextMenuState | null;
  inspectorNodeId: string | null;
  statsOpen: boolean;
  accountMenuOpen: boolean;
  toasts: ToastItem[];
  pendingConfirm: PendingConfirm | null;
  pendingCloudConflict: VersionConflictDetails | null;

  saveStatus: SaveStatus;
  saveRevision: number;
  lastSavedAt: string | null;
  saveError: string | null;
  dirty: boolean;
  dirtyGeneration: number;
  autoSaveIntervalSeconds: number;

  zoom: number;
  lastSpeed: 1 | 2;

  initializeGame: (payload: {
    world: WorldDefinition;
    snapshot: GameState;
    save: SaveMeta;
    account: AccountUser;
    autoSaveIntervalSeconds?: number;
  }) => void;
  reloadFromCloud: (payload: {
    world: WorldDefinition;
    snapshot: GameState;
    save: SaveMeta;
  }) => void;
  resetGame: () => void;

  applyFlowNodeChanges: (changes: FlowNodeChanges) => void;
  applyFlowEdgeChanges: (changes: FlowEdgeChanges) => void;
  selectOnlyNode: (nodeId: string) => void;
  clearSelection: () => void;
  setBuildTool: (tool: BuildingType | null) => void;
  placeBuilding: (type: BuildingType, position: { x: number; y: number }) => string | null;
  commitBuildingPosition: (nodeId: string, position: { x: number; y: number }) => void;
  connectNodes: (pending: {
    sourceNodeId: string;
    sourcePortId: string;
    targetNodeId: string;
    targetPortId: string;
  }) => void;
  requestRecipeChange: (buildingId: string, recipeId: string) => void;
  requestDeleteSelection: () => void;
  requestDeleteNode: (nodeId: string) => void;
  confirmPending: () => void;
  cancelPending: () => void;
  setBuildingEnabled: (buildingId: string, enabled: boolean) => void;
  setPlaySpeed: (speed: PlaySpeed) => void;
  toggleBuildingEnabled: (buildingId: string) => void;
  tick: () => void;

  openRecipePicker: (buildingId: string) => void;
  closePicker: () => void;
  openContextMenu: (nodeId: string, x: number, y: number) => void;
  closeContextMenu: () => void;
  toggleNodeDirection: (nodeId: string) => void;
  openInspector: (nodeId: string) => void;
  closeInspector: () => void;
  toggleStats: () => void;
  setStatsOpen: (open: boolean) => void;
  toggleAccountMenu: () => void;
  closeAccountMenu: () => void;

  pushToast: (message: string, tone?: ToastTone) => void;
  dismissToast: (id: number) => void;

  cloudSaveStarted: () => void;
  cloudSaveSucceeded: (save: SaveMeta, generation: number) => void;
  cloudSaveFailed: (message: string) => void;
  cloudSaveConflict: (details: VersionConflictDetails) => void;
  adoptCloudBaseRevision: (revision: number) => void;

  setZoom: (zoom: number) => void;
}

export const useGameStore = create<GameStore>((set, get) => ({
  world: null,
  gameState: null,
  account: null,
  flowNodes: [],
  flowEdges: [],

  buildTool: null,
  selectedNodeIds: [],
  selectedEdgeIds: [],
  picker: null,
  contextMenu: null,
  inspectorNodeId: null,
  statsOpen: false,
  accountMenuOpen: false,
  toasts: [],
  pendingConfirm: null,
  pendingCloudConflict: null,

  saveStatus: 'idle',
  saveRevision: 0,
  lastSavedAt: null,
  saveError: null,
  dirty: false,
  dirtyGeneration: 0,
  autoSaveIntervalSeconds: 120,

  zoom: 0.72,
  lastSpeed: 1,

  initializeGame: ({ world, snapshot, save, account, autoSaveIntervalSeconds }) => {
    set({
      world,
      gameState: snapshot,
      account,
      flowNodes: buildFlowNodes(world, snapshot),
      flowEdges: buildFlowEdges(snapshot),
      buildTool: null,
      selectedNodeIds: [],
      selectedEdgeIds: [],
      picker: null,
      contextMenu: null,
      inspectorNodeId: null,
      statsOpen: false,
      accountMenuOpen: false,
      toasts: [],
      pendingConfirm: null,
      pendingCloudConflict: null,
      saveStatus: initialSaveStatus(save),
      saveRevision: save.revision,
      lastSavedAt: save.lastSavedAt,
      saveError: null,
      dirty: false,
      dirtyGeneration: 0,
      autoSaveIntervalSeconds:
        typeof autoSaveIntervalSeconds === 'number' && Number.isFinite(autoSaveIntervalSeconds) && autoSaveIntervalSeconds > 0
          ? autoSaveIntervalSeconds
          : 120,
      zoom: 0.72,
      lastSpeed: snapshot.playSpeed === 2 ? 2 : 1,
    });
  },

  reloadFromCloud: ({ world, snapshot, save }) => {
    set((state) => ({
      world,
      gameState: snapshot,
      flowNodes: buildFlowNodes(world, snapshot),
      flowEdges: buildFlowEdges(snapshot),
      buildTool: null,
      selectedNodeIds: [],
      selectedEdgeIds: [],
      picker: null,
      contextMenu: null,
      inspectorNodeId: null,
      pendingConfirm: null,
      pendingCloudConflict: null,
      saveStatus: initialSaveStatus(save),
      saveRevision: save.revision,
      lastSavedAt: save.lastSavedAt,
      saveError: null,
      dirty: false,
      dirtyGeneration: state.dirtyGeneration + 1,
      lastSpeed: snapshot.playSpeed === 2 ? 2 : snapshot.playSpeed === 1 ? 1 : state.lastSpeed,
    }));
  },

  resetGame: () => {
    set({
      world: null,
      gameState: null,
      account: null,
      flowNodes: [],
      flowEdges: [],
      buildTool: null,
      selectedNodeIds: [],
      selectedEdgeIds: [],
      picker: null,
      contextMenu: null,
      inspectorNodeId: null,
      statsOpen: false,
      accountMenuOpen: false,
      toasts: [],
      pendingConfirm: null,
      pendingCloudConflict: null,
      saveStatus: 'idle',
      saveRevision: 0,
      lastSavedAt: null,
      saveError: null,
      dirty: false,
      dirtyGeneration: 0,
      autoSaveIntervalSeconds: 120,
      zoom: 0.72,
      lastSpeed: 1,
    });
  },

  applyFlowNodeChanges: (changes) => {
    const nextNodes = changes
      .applyTo(get().flowNodes)
      .filter((node): node is FactoryNode => node !== undefined);
    const selectedNodeIds = nextNodes
      .filter((node) => node.selected === true)
      .map((node) => node.id);
    set({ flowNodes: nextNodes, selectedNodeIds });
  },

  applyFlowEdgeChanges: (changes) => {
    const nextEdges = changes
      .applyTo(get().flowEdges)
      .filter((edge): edge is FactoryEdge => edge !== undefined);
    const selectedEdgeIds = nextEdges
      .filter((edge) => edge.selected === true)
      .map((edge) => edge.id);
    set({ flowEdges: nextEdges, selectedEdgeIds });
  },

  selectOnlyNode: (nodeId) => {
    set((state) => ({
      flowNodes: state.flowNodes.map((node) => ({
        ...node,
        selected: node.id === nodeId,
      })),
      flowEdges: state.flowEdges.map((edge) => ({ ...edge, selected: false })),
      selectedNodeIds: [nodeId],
      selectedEdgeIds: [],
    }));
  },

  clearSelection: () => {
    set((state) => ({
      flowNodes: state.flowNodes.map((node) =>
        node.selected ? { ...node, selected: false } : node,
      ),
      flowEdges: state.flowEdges.map((edge) =>
        edge.selected ? { ...edge, selected: false } : edge,
      ),
      selectedNodeIds: [],
      selectedEdgeIds: [],
      picker: null,
      inspectorNodeId: null,
    }));
  },

  setBuildTool: (tool) => {
    set({ buildTool: tool, accountMenuOpen: false, contextMenu: null });
  },

  placeBuilding: (type, position) => {
    const { world, gameState } = get();
    if (!world || !gameState) return null;
    const result = addBuilding(gameState, type, position);
    const building = result.building;
    const newNode: FactoryNode = {
      id: building.id,
      type: 'building',
      position: { ...building.position },
      data: { kind: 'building', buildingId: building.id },
      draggable: true,
      selectable: true,
      selected: true,
    };
    set((state) => ({
      gameState: result.state,
      flowNodes: [
        ...state.flowNodes.map((node) => (node.selected ? { ...node, selected: false } : node)),
        newNode,
      ],
      flowEdges: state.flowEdges.map((edge) =>
        edge.selected ? { ...edge, selected: false } : edge,
      ),
      selectedNodeIds: [building.id],
      selectedEdgeIds: [],
      inspectorNodeId: null,
      contextMenu: null,
      ...dirtyPatch(state),
    }));
    return building.id;
  },

  commitBuildingPosition: (nodeId, position) => {
    const { world, gameState, flowNodes } = get();
    if (!world || !gameState) return;
    const existing = gameState.buildingNodes[nodeId];
    if (!existing) return;
    const snapped = snapPosition(position);
    const currentFlowNode = flowNodes.find((node) => node.id === nodeId);
    const renderNode =
      currentFlowNode && (currentFlowNode.position.x !== snapped.x || currentFlowNode.position.y !== snapped.y)
        ? { ...currentFlowNode, position: { ...snapped } }
        : currentFlowNode;
    if (existing.position.x === snapped.x && existing.position.y === snapped.y) {
      if (renderNode && currentFlowNode && renderNode !== currentFlowNode) {
        set({ flowNodes: flowNodes.map((node) => (node.id === nodeId ? renderNode : node)) });
      }
      return;
    }
    const nextState = moveBuilding(gameState, nodeId, snapped);
    set((state) => ({
      gameState: nextState,
      flowNodes: state.flowNodes.map((node) => (node.id === nodeId ? { ...node, position: { ...snapped } } : node)),
      ...dirtyPatch(state),
    }));
  },

  connectNodes: (pending) => {
    const { world, gameState } = get();
    if (!world || !gameState) return;
    const result = addConnection(world, gameState, pending);
    if (!result.ok) {
      if (result.code === 'DRILL_ALREADY_BOUND' && isResourceZoneId(world, pending.sourceNodeId)) {
        const conflict = getMiningBindingConflict(world, gameState, pending.targetNodeId, pending.sourceNodeId);
        if (conflict) {
          set({
            pendingConfirm: {
              conflict,
              action: {
                type: 'mining_binding',
                drillId: pending.targetNodeId,
                zoneId: pending.sourceNodeId,
              },
            },
            picker: null,
          });
          return;
        }
      }
      get().pushToast(result.message, 'warning');
      return;
    }
    set((state) => ({
      gameState: result.state,
      flowEdges: buildFlowEdges(result.state, []),
      selectedEdgeIds: [],
      ...dirtyPatch(state),
    }));
  },

  requestRecipeChange: (buildingId, recipeId) => {
    const { world, gameState } = get();
    if (!world || !gameState) return;
    const building = gameState.buildingNodes[buildingId];
    if (!building) return;
    if (building.recipeId === recipeId) {
      set({ picker: null });
      return;
    }
    let conflict: ChangeConflict | null;
    try {
      conflict = getRecipeChangeConflict(world, gameState, buildingId, recipeId);
    } catch (error) {
      get().pushToast(error instanceof Error ? error.message : '无法更换配方', 'error');
      set({ picker: null });
      return;
    }
    if (conflict) {
      set({
        picker: null,
        pendingConfirm: {
          conflict,
          action: { type: 'recipe', buildingId, recipeId },
        },
      });
      return;
    }
    const nextState = applyRecipeChange(gameState, buildingId, recipeId);
    const recipe = getRecipeDef(recipeId);
    set((state) => ({
      gameState: nextState,
      flowEdges: buildFlowEdges(nextState, []),
      selectedEdgeIds: [],
      picker: null,
      pendingConfirm: null,
      ...dirtyPatch(state),
    }));
    if (recipe) get().pushToast('已设置配方：' + recipe.name, 'success');
  },

  requestDeleteSelection: () => {
    const { world, gameState, selectedNodeIds, selectedEdgeIds } = get();
    if (!world || !gameState) return;
    const buildingIds = selectedNodeIds.filter((id) => isBuildingNode(gameState, id));
    const resourceIds = selectedNodeIds.filter((id) => isResourceZoneId(world, id));
    const conflict = getDeleteConflict(world, gameState, buildingIds, selectedEdgeIds);
    if (!conflict) {
      if (resourceIds.length > 0) get().pushToast('资源矿区永久固定，不可删除或移动', 'warning');
      return;
    }
    set({
      pendingConfirm: {
        conflict,
        action: { type: 'delete', nodeIds: buildingIds, edgeIds: [...selectedEdgeIds] },
      },
      picker: null,
      contextMenu: null,
    });
  },

  requestDeleteNode: (nodeId) => {
    const { world, gameState } = get();
    if (!world || !gameState) return;
    if (isResourceZoneId(world, nodeId) || !isBuildingNode(gameState, nodeId)) {
      get().pushToast('资源矿区永久固定，不可删除或移动', 'warning');
      return;
    }
    const conflict = getDeleteConflict(world, gameState, [nodeId], []);
    if (!conflict) return;
    set({
      pendingConfirm: {
        conflict,
        action: { type: 'delete', nodeIds: [nodeId], edgeIds: [] },
      },
      picker: null,
      contextMenu: null,
    });
  },

  confirmPending: () => {
    const { world, gameState, pendingConfirm } = get();
    if (!world || !gameState || !pendingConfirm) return;
    const action = pendingConfirm.action;
    let nextState: GameState;
    let toastMessage = '';
    let toastTone: ToastTone = 'success';
    let nextPendingConfirm: PendingConfirm | null = null;

    if (action.type === 'delete') {
      nextState = deleteBuildingsAndConnections(world, gameState, action.nodeIds, action.edgeIds);
      const removedBuildingIds = new Set(
        action.nodeIds.filter((id) => isBuildingNode(gameState, id) && !nextState.buildingNodes[id]),
      );
      set((state) => ({
        gameState: nextState,
        flowNodes: state.flowNodes.filter(
          (node) => !(node.data.kind === 'building' && removedBuildingIds.has(node.data.buildingId)),
        ),
        flowEdges: buildFlowEdges(nextState, []),
        selectedNodeIds: [],
        selectedEdgeIds: [],
        pendingConfirm: null,
        contextMenu: null,
        inspectorNodeId:
          state.inspectorNodeId &&
          (isResourceZoneId(world, state.inspectorNodeId) ||
            nextState.buildingNodes[state.inspectorNodeId] !== undefined)
            ? state.inspectorNodeId
            : null,
        ...dirtyPatch(state),
      }));
      get().pushToast(
        removedBuildingIds.size > 0
          ? '已拆除 ' + removedBuildingIds.size + ' 个建筑'
          : '已删除连接',
        'info',
      );
      return;
    }

    if (action.type === 'recipe') {
      nextState = applyRecipeChange(gameState, action.buildingId, action.recipeId);
      const recipe = getRecipeDef(action.recipeId);
      toastMessage = '已更换配方为：' + (recipe?.name ?? action.recipeId);
    } else {
      nextState = applyMiningBinding(world, gameState, action.drillId, action.zoneId);
      toastMessage = '已更换矿区绑定';
    }
    set((state) => ({
      gameState: nextState,
      flowNodes: state.flowNodes.map((node) => ({ ...node })),
      flowEdges: buildFlowEdges(nextState, []),
      selectedEdgeIds: [],
      pendingConfirm: nextPendingConfirm,
      ...dirtyPatch(state),
    }));
    if (toastMessage) get().pushToast(toastMessage, toastTone);
  },

  cancelPending: () => {
    set({ pendingConfirm: null });
  },

  setBuildingEnabled: (buildingId, enabled) => {
    const { gameState } = get();
    if (!gameState) return;
    const nextState = setBuildingEnabledCommand(gameState, buildingId, enabled);
    if (nextState === gameState) return;
    set((state) => ({ gameState: nextState, ...dirtyPatch(state) }));
  },

  toggleBuildingEnabled: (buildingId) => {
    const { gameState } = get();
    const building = gameState?.buildingNodes[buildingId];
    if (!building) return;
    get().setBuildingEnabled(buildingId, !building.enabled);
  },

  setPlaySpeed: (speed) => {
    const { gameState } = get();
    if (!gameState) return;
    const nextState = setPlaySpeedCommand(gameState, speed);
    if (nextState === gameState) return;
    set((state) => ({
      gameState: nextState,
      lastSpeed: speed === 2 ? 2 : speed === 1 ? 1 : state.lastSpeed,
      ...dirtyPatch(state),
    }));
  },

  tick: () => {
    const { world, gameState } = get();
    if (!world || !gameState || gameState.playSpeed === 0) return;
    const nextState = advanceSimulation(world, gameState);
    if (nextState === gameState) return;
    set((state) => ({ gameState: nextState, ...dirtyPatch(state) }));
  },

  openRecipePicker: (buildingId) => {
    const building = get().gameState?.buildingNodes[buildingId];
    if (!building) return;
    const def = getBuildingDef(building.definitionId);
    if (!def.recipeBuildingType) return;
    set({ picker: { kind: 'recipe', buildingId }, accountMenuOpen: false, contextMenu: null });
  },

  closePicker: () => {
    set({ picker: null });
  },

  openContextMenu: (nodeId, x, y) => {
    set({ contextMenu: { nodeId, x, y }, picker: null, accountMenuOpen: false });
  },

  closeContextMenu: () => {
    set({ contextMenu: null });
  },

  toggleNodeDirection: (nodeId) => {
    const { world, gameState } = get();
    if (!world || !gameState) return;
    if (!isResourceZoneId(world, nodeId) && !isBuildingNode(gameState, nodeId)) return;
    const wasReversed = gameState.reversedNodeIds.includes(nodeId);
    const nextState = applyNodeDirectionToggle(gameState, nodeId);
    set((state) => ({
      gameState: nextState,
      contextMenu: null,
      picker: null,
      accountMenuOpen: false,
      ...dirtyPatch(state),
    }));
    get().pushToast(wasReversed ? '已恢复默认方向' : '已反转方向', 'info');
  },

  openInspector: (nodeId) => {
    get().selectOnlyNode(nodeId);
    set({ inspectorNodeId: nodeId, contextMenu: null, picker: null, accountMenuOpen: false });
  },

  closeInspector: () => {
    set({ inspectorNodeId: null });
  },

  toggleStats: () => {
    set((state) => ({ statsOpen: !state.statsOpen, accountMenuOpen: false }));
  },

  setStatsOpen: (open) => {
    set({ statsOpen: open });
  },

  toggleAccountMenu: () => {
    set((state) => ({ accountMenuOpen: !state.accountMenuOpen }));
  },

  closeAccountMenu: () => {
    set({ accountMenuOpen: false });
  },

  pushToast: (message, tone = 'info') => {
    const toast: ToastItem = { id: toastSequence++, message, tone };
    set((state) => ({ toasts: [...state.toasts.slice(-3), toast] }));
  },

  dismissToast: (id) => {
    set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) }));
  },

  cloudSaveStarted: () => {
    set({ saveStatus: 'saving', saveError: null });
  },

  cloudSaveSucceeded: (save, generation) => {
    set((state) => {
      const unchanged = state.dirtyGeneration === generation;
      return {
        saveRevision: save.revision,
        lastSavedAt: save.lastSavedAt,
        saveError: null,
        pendingCloudConflict: null,
        dirty: !unchanged,
        saveStatus: unchanged ? 'synced' : 'dirty',
      };
    });
  },

  cloudSaveFailed: (message) => {
    set({ saveStatus: 'error', saveError: message });
  },

  cloudSaveConflict: (details) => {
    set({ saveStatus: 'conflict', pendingCloudConflict: details, saveError: null });
  },

  adoptCloudBaseRevision: (revision) => {
    set({
      saveRevision: revision,
      pendingCloudConflict: null,
      saveStatus: 'dirty',
      saveError: null,
    });
  },

  setZoom: (zoom) => {
    if (!Number.isFinite(zoom) || zoom <= 0) return;
    const current = get().zoom;
    if (Math.abs(current - zoom) < 0.002) return;
    set({ zoom });
  },
}));

export type { FactoryEdge, FactoryNode, FactoryNodeData };
export type { Node, Edge };
export { buildFlowEdges, buildFlowNodes } from './flowProjection';
