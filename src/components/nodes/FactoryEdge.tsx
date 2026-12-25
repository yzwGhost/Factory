import { memo, useState, type CSSProperties } from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  Position,
  type EdgeProps,
} from '@xyflow/react';
import { useGameStore } from '../../editor/gameStore';
import type { FactoryEdge as FactoryEdgeType } from '../../editor/flowProjection';
import { itemName } from '../../domain/registry';
import { rollingRate } from '../../simulation/status';

function pipeArrowPath(
  targetX: number,
  targetY: number,
  targetPosition: Position,
): string {
  // Small fixed-size arrow just before the target port; independent of pipe stroke width.
  let dx = 0;
  let dy = 0;
  if (targetPosition === Position.Left) dx = 1;
  else if (targetPosition === Position.Right) dx = -1;
  else if (targetPosition === Position.Top) dy = 1;
  else dy = -1;
  const gap = 9;
  const length = 7.5;
  const half = 3.8;
  const tipX = targetX - dx * gap;
  const tipY = targetY - dy * gap;
  const baseX = tipX - dx * length;
  const baseY = tipY - dy * length;
  const perpX = -dy * half;
  const perpY = dx * half;
  return (
    'M ' + tipX + ' ' + tipY +
    ' L ' + (baseX + perpX) + ' ' + (baseY + perpY) +
    ' L ' + (baseX - perpX) + ' ' + (baseY - perpY) +
    ' Z'
  );
}

export const FactoryEdge = memo(function FactoryEdge({
  id,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  selected,
  data,
}: EdgeProps<FactoryEdgeType>) {
  const [hovered, setHovered] = useState(false);
  const history = useGameStore((state) => state.gameState?.rollingStats.edgeTransfers[id]);
  const selectedNodeIds = useGameStore((state) => state.selectedNodeIds);
  const selectedEdgeIds = useGameStore((state) => state.selectedEdgeIds);
  const playSpeed = useGameStore((state) => state.gameState?.playSpeed ?? 0);

  const rate = rollingRate(history);
  const isEdgeSelected = selected === true || selectedEdgeIds.includes(id);
  const isAdjacent = selectedNodeIds.includes(source) || selectedNodeIds.includes(target);
  const hasNodeSelection = selectedNodeIds.length > 0;
  const highlighted = isEdgeSelected || isAdjacent || hovered;
  const dimmed = hasNodeSelection && !isAdjacent && !hovered && !isEdgeSelected;
  const flowing = playSpeed > 0 && rate.perMinute > 0 && !dimmed;

  const [edgePath, labelX, labelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    borderRadius: 16,
    offset: 24,
  });

  const itemId = data?.itemId;
  const isMixedPipe = itemId === '*';
  const flowColor = isMixedPipe ? '#c6e3d1' : '#a9d0e8';
  const flowDuration =
    Math.max(0.42, Math.min(1.4, 150 / Math.max(rate.perMinute, 1))) + 's';
  const pipeOpacity = dimmed ? 0.42 : 1;

  const casingStyle: CSSProperties = {
    stroke: '#090c0e',
    strokeWidth: 15,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    opacity: pipeOpacity,
  };
  const rimStyle: CSSProperties = {
    stroke: highlighted ? '#86a6bb' : '#586d7a',
    strokeWidth: 11,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    opacity: pipeOpacity,
  };
  const bodyStyle: CSSProperties = {
    stroke: highlighted ? '#3b4c57' : '#2d3a43',
    strokeWidth: 8,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    opacity: pipeOpacity,
  };
  const channelStyle: CSSProperties = {
    stroke: '#0d1418',
    strokeWidth: 4.6,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    opacity: pipeOpacity,
  };
  const idleLayerStyle: CSSProperties = {
    stroke: highlighted ? '#4c6474' : '#334650',
    strokeWidth: 2.2,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    opacity: dimmed ? 0.4 : 0.85,
  };
  const flowStyle: CSSProperties = {
    stroke: flowColor,
    strokeWidth: 3.2,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    strokeDasharray: '2 12',
    animation: 'factory-pipe-flow ' + flowDuration + ' linear infinite',
    filter: 'drop-shadow(0 0 3px ' + flowColor + '88)',
  };
  const interactionStyle: CSSProperties = {
    stroke: 'transparent',
    strokeWidth: 2,
  };
  const arrowColor = highlighted ? '#a8c9dd' : '#6d8798';
  const arrowPath = pipeArrowPath(targetX, targetY, targetPosition);

  const showLabel = hovered || isEdgeSelected;
  const label =
    rate.observedSeconds === 0
      ? '尚无流量'
      : rate.perMinute.toFixed(1) +
        '/min' +
        (rate.observedSeconds < 60 ? ' · 观察 ' + rate.observedSeconds + 's' : '');
  const edgeTitle = itemId ? (isMixedPipe ? '混合物料' : itemName(itemId)) + ' · 管道实际吞吐量' : '管道实际吞吐量';

  return (
    <>
      <g
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        className={
          'factory-edge factory-pipe' +
          (highlighted ? ' is-highlighted' : '') +
          (dimmed ? ' is-dimmed' : '') +
          (flowing ? ' is-flowing' : '')
        }
        data-flowing={flowing ? 'true' : 'false'}
        data-edge-id={id}
      >
        <BaseEdge id={id + '-casing'} path={edgePath} style={casingStyle} interactionWidth={0} />
        <BaseEdge id={id + '-rim'} path={edgePath} style={rimStyle} interactionWidth={0} />
        <BaseEdge id={id + '-body'} path={edgePath} style={bodyStyle} interactionWidth={0} />
        <BaseEdge id={id + '-channel'} path={edgePath} style={channelStyle} interactionWidth={0} />
        {flowing ? (
          <BaseEdge
            id={id + '-flow'}
            path={edgePath}
            style={flowStyle}
            interactionWidth={0}
            className="pipe-flow-layer"
          />
        ) : (
          <BaseEdge
            id={id + '-idle'}
            path={edgePath}
            style={idleLayerStyle}
            interactionWidth={0}
            className="pipe-idle-layer"
          />
        )}
        <path
          d={arrowPath}
          fill={arrowColor}
          opacity={dimmed ? 0.4 : 0.95}
          className="pipe-direction-arrow"
          pointerEvents="none"
        />
        <BaseEdge
          id={id + '-interaction'}
          path={edgePath}
          style={interactionStyle}
          interactionWidth={28}
        />
      </g>
      {showLabel ? (
        <EdgeLabelRenderer>
          <div
            className={'edge-label' + (isEdgeSelected ? ' is-selected' : '')}
            style={{
              transform: 'translate(-50%, -50%) translate(' + labelX + 'px,' + labelY + 'px)',
              pointerEvents: 'none',
            }}
            title={edgeTitle}
          >
            {label}
            {isMixedPipe ? <span className="edge-label__mixed">混合</span> : null}
          </div>
        </EdgeLabelRenderer>
      ) : null}
    </>
  );
});
