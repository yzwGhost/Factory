import { useCallback, useEffect, useRef } from 'react';
import {
  Background,
  BackgroundVariant,
  ConnectionLineType,
  ConnectionMode,
  ReactFlow,
  ViewportPortal,
  useReactFlow,
  type Connection,
  type EdgeTypes,
  type NodeTypes,
} from '@xyflow/react';
import {
  useGameStore,
  type FlowEdgeChanges,
  type FlowNodeChanges,
} from './gameStore';
import type { FactoryEdge, FactoryNode } from './flowProjection';
import { ResourceNode } from '../components/nodes/ResourceNode';
import { BuildingNode } from '../components/nodes/BuildingNode';
import { FactoryEdge as FactoryEdgeComponent } from '../components/nodes/FactoryEdge';
import { getBuildingDef } from '../domain/registry';
import type { BuildingType } from '../domain/types';

const nodeTypes = {
  resource: ResourceNode,
  building: BuildingNode,
} as unknown as NodeTypes;

const edgeTypes = {
  factory: FactoryEdgeComponent,
} as unknown as EdgeTypes;

const BUILDING_TYPES: readonly BuildingType[] = [
  'mining_drill',
  'smelter',
  'assembler',
  'storage',
];

function isBuildingType(value: string): value is BuildingType {
  return (BUILDING_TYPES as readonly string[]).includes(value);
}

export function CanvasBoard() {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const initializedWorldRef = useRef<string | null>(null);
  const { setViewport, screenToFlowPosition } = useReactFlow();

  const flowNodes = useGameStore((state) => state.flowNodes);
  const flowEdges = useGameStore((state) => state.flowEdges);
  const buildTool = useGameStore((state) => state.buildTool);
  const zoom = useGameStore((state) => state.zoom);
  const world = useGameStore((state) => state.world);

  const detailLevel = zoom < 0.5 ? 'low' : zoom < 0.72 ? 'mid' : 'high';

  useEffect(() => {
    const worldId = world?.worldId;
    if (!worldId || initializedWorldRef.current === worldId) return;
    const frame = window.requestAnimationFrame(() => {
      const element = wrapperRef.current;
      if (!element) return;
      const rect = element.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;
      // Initial view focuses the ordinary-rarity upper resource slots and the
      // construction space to their right; the remaining zones are below.
      const region = { x: -900, y: -860, width: 1300, height: 1080 };
      const padLeft = 120;
      const padRight = 70;
      const padTop = 58;
      const padBottom = 58;
      const availableWidth = Math.max(200, rect.width - padLeft - padRight);
      const availableHeight = Math.max(200, rect.height - padTop - padBottom);
      const nextZoom = Math.max(
        0.45,
        Math.min(0.88, Math.min(availableWidth / region.width, availableHeight / region.height)),
      );
      const x = padLeft + (availableWidth - region.width * nextZoom) / 2 - region.x * nextZoom;
      const y = padTop + (availableHeight - region.height * nextZoom) / 2 - region.y * nextZoom;
      initializedWorldRef.current = worldId;
      void setViewport({ x, y, zoom: nextZoom }, { duration: 0 });
      useGameStore.getState().setZoom(nextZoom);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [world?.worldId, setViewport]);

  const onNodesChange = useCallback((changes: FlowNodeChanges) => {
    useGameStore.getState().applyFlowNodeChanges(changes);
  }, []);

  const onEdgesChange = useCallback((changes: FlowEdgeChanges) => {
    useGameStore.getState().applyFlowEdgeChanges(changes);
  }, []);

  const onConnect = useCallback((connection: Connection) => {
    if (
      !connection.source ||
      !connection.target ||
      !connection.sourceHandle ||
      !connection.targetHandle
    ) {
      useGameStore.getState().pushToast('连接无效：缺少端口信息', 'warning');
      return;
    }
    useGameStore.getState().connectNodes({
      sourceNodeId: connection.source,
      sourcePortId: connection.sourceHandle,
      targetNodeId: connection.target,
      targetPortId: connection.targetHandle,
    });
  }, []);

  const onNodeDragStop = useCallback((_event: unknown, node: FactoryNode) => {
    useGameStore.getState().commitBuildingPosition(node.id, { x: node.position.x, y: node.position.y });
  }, []);

  const onPaneClick = useCallback(
    (event: React.MouseEvent) => {
      const state = useGameStore.getState();
      if (state.buildTool) {
        const position = screenToFlowPosition({ x: event.clientX, y: event.clientY });
        state.placeBuilding(state.buildTool, position);
      } else {
        state.closePicker();
      }
      state.closeAccountMenu();
    },
    [screenToFlowPosition],
  );

  const onDragOver = useCallback((event: React.DragEvent) => {
    if (event.dataTransfer.types.includes('application/x-node-factory-building')) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    }
  }, []);

  const onDrop = useCallback(
    (event: React.DragEvent) => {
      const raw =
        event.dataTransfer.getData('application/x-node-factory-building') ||
        event.dataTransfer.getData('text/plain');
      if (!raw || !isBuildingType(raw)) return;
      event.preventDefault();
      const position = screenToFlowPosition({ x: event.clientX, y: event.clientY });
      useGameStore.getState().placeBuilding(raw, position);
    },
    [screenToFlowPosition],
  );

  const isValidConnection = useCallback(() => true, []);

  const zones = world?.resourceZoneNodes ?? [];
  let beltStyle: React.CSSProperties | null = null;
  if (zones.length > 0) {
    const top = Math.min(...zones.map((zone) => zone.position.y)) - 52;
    const bottom = Math.max(...zones.map((zone) => zone.position.y)) + 128 + 28;
    beltStyle = {
      position: 'absolute',
      left: -842,
      top,
      width: 212,
      height: bottom - top,
    };
  }

  return (
    <div
      ref={wrapperRef}
      className="canvas-stage"
      data-detail={detailLevel}
      data-build-mode={buildTool ? 'true' : 'false'}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      <ReactFlow<FactoryNode, FactoryEdge>
        nodes={flowNodes}
        edges={flowEdges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onNodeDragStop={onNodeDragStop}
        onPaneClick={onPaneClick}
        onMove={(_event, viewport) => useGameStore.getState().setZoom(viewport.zoom)}
        isValidConnection={isValidConnection}
        connectionMode={ConnectionMode.Strict}
        connectionLineType={ConnectionLineType.SmoothStep}
        connectionLineStyle={{ stroke: '#8daec5', strokeWidth: 2, strokeDasharray: '5 4' }}
        connectionRadius={28}
        defaultEdgeOptions={{ type: 'factory' }}
        snapToGrid
        snapGrid={[20, 20]}
        panOnDrag
        selectionKeyCode="Shift"
        multiSelectionKeyCode="Shift"
        deleteKeyCode={null}
        onlyRenderVisibleElements
        minZoom={0.25}
        maxZoom={1.8}
        fitView={false}
        proOptions={{ hideAttribution: true }}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={20}
          size={1}
          color="#353A3F"
        />
        {beltStyle ? (
          <ViewportPortal>
            <div className="resource-belt" style={beltStyle} aria-hidden="true">
              <span className="resource-belt__title">矿产资源带</span>
            </div>
          </ViewportPortal>
        ) : null}
      </ReactFlow>
      {buildTool ? (
        <div className="build-hint" role="status">
          <span className="build-hint__dot" />
          <span>建造模式：{getBuildingDef(buildTool).name} · 点击画布放置或从工具栏拖放</span>
          <kbd>Esc</kbd>
          <span>退出</span>
        </div>
      ) : null}
    </div>
  );
}
