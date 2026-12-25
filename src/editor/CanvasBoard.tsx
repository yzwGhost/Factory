import { useCallback, useEffect, useRef, type CSSProperties, type DragEvent, type MouseEvent as ReactMouseEvent } from 'react';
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
import { getBuildingDef, getOreDef } from '../domain/registry';
import { getCategoryRegionViews, getResourceBeltBounds } from '../domain/beltLayout';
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
  const zones = world?.resourceZoneNodes ?? [];

  const detailLevel = zoom < 0.5 ? 'low' : zoom < 0.72 ? 'mid' : 'high';

  useEffect(() => {
    const worldId = world?.worldId;
    if (!worldId || initializedWorldRef.current === worldId) return;
    const zoneList = world?.resourceZoneNodes ?? [];
    if (zoneList.length === 0) return;
    const frame = window.requestAnimationFrame(() => {
      const element = wrapperRef.current;
      if (!element) return;
      const rect = element.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;
      // Frame the enlarged grouped resource belt plus construction space to its right.
      const minX = Math.min(...zoneList.map((zone) => zone.position.x));
      const maxX = Math.max(...zoneList.map((zone) => zone.position.x + 120));
      const minY = Math.min(...zoneList.map((zone) => zone.position.y));
      const maxY = Math.max(...zoneList.map((zone) => zone.position.y + 128));
      const region = {
        x: minX - 70,
        y: minY - 70,
        width: maxX - minX + 140 + 470,
        height: maxY - minY + 150,
      };
      const padLeft = 120;
      const padRight = 70;
      const padTop = 58;
      const padBottom = 58;
      const availableWidth = Math.max(200, rect.width - padLeft - padRight);
      const availableHeight = Math.max(200, rect.height - padTop - padBottom);
      const nextZoom = Math.max(
        0.45,
        Math.min(0.84, Math.min(availableWidth / region.width, availableHeight / region.height)),
      );
      const x = padLeft + (availableWidth - region.width * nextZoom) / 2 - region.x * nextZoom;
      const y = padTop + (availableHeight - region.height * nextZoom) / 2 - region.y * nextZoom;
      initializedWorldRef.current = worldId;
      void setViewport({ x, y, zoom: nextZoom }, { duration: 0 });
      useGameStore.getState().setZoom(nextZoom);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [world?.worldId, world?.resourceZoneNodes, setViewport]);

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
    (event: ReactMouseEvent) => {
      const state = useGameStore.getState();
      state.closeContextMenu();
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

  const onNodeContextMenu = useCallback((event: ReactMouseEvent, node: FactoryNode) => {
    event.preventDefault();
    useGameStore.getState().openContextMenu(node.id, event.clientX, event.clientY);
  }, []);

  const onPaneContextMenu = useCallback((event: MouseEvent | ReactMouseEvent) => {
    event.preventDefault();
    useGameStore.getState().closeContextMenu();
  }, []);

  const onDragOver = useCallback((event: DragEvent) => {
    if (event.dataTransfer.types.includes('application/x-node-factory-building')) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    }
  }, []);

  const onDrop = useCallback(
    (event: DragEvent) => {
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

  const beltBounds = getResourceBeltBounds(zones);
  const categoryViews = getCategoryRegionViews(zones);

  return (
    <div
      ref={wrapperRef}
      className="canvas-stage"
      data-detail={detailLevel}
      data-build-mode={buildTool ? 'true' : 'false'}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onContextMenu={(event) => event.preventDefault()}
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
        onNodeContextMenu={onNodeContextMenu}
        onPaneContextMenu={onPaneContextMenu}
        onEdgeContextMenu={onPaneContextMenu}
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
        <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="#353A3F" />
        {beltBounds ? (
          <ViewportPortal>
            <div
              className="resource-belt"
              style={
                {
                  position: 'absolute',
                  left: beltBounds.x,
                  top: beltBounds.y,
                  width: beltBounds.width,
                  height: beltBounds.height,
                } as CSSProperties
              }
              aria-hidden="true"
            >
              <span className="resource-belt__title">矿产资源带</span>
              {categoryViews.map((view) => {
                const ore = getOreDef(view.itemId);
                return (
                  <div
                    key={view.itemId}
                    className="resource-region"
                    data-category={view.itemId}
                    style={{
                      position: 'absolute',
                      left: view.x - beltBounds.x,
                      top: view.y - beltBounds.y,
                      width: view.width,
                      height: view.height,
                    }}
                  >
                    <span className="resource-region__label">{ore?.name ?? view.itemId}区</span>
                  </div>
                );
              })}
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
