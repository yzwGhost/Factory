import { memo, useState, type CSSProperties } from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  type EdgeProps,
} from '@xyflow/react';
import { useGameStore } from '../../editor/gameStore';
import type { FactoryEdge as FactoryEdgeType } from '../../editor/flowProjection';
import { itemName } from '../../domain/registry';
import { rollingRate } from '../../simulation/status';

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
  markerEnd,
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
    borderRadius: 12,
    offset: 22,
  });

  const stroke = dimmed ? '#46525c' : highlighted ? '#adc6d7' : '#70899b';
  const style: CSSProperties = {
    stroke,
    strokeWidth: highlighted ? 2.2 : 1.7,
    opacity: dimmed ? 0.68 : 0.95,
    strokeDasharray: flowing ? '7 5' : undefined,
    animation: flowing ? 'factory-flow-dash 1.1s linear infinite' : undefined,
    filter: highlighted ? 'drop-shadow(0 0 3px rgba(136, 168, 196, 0.35))' : undefined,
  };

  const showLabel = hovered || isEdgeSelected;
  const label =
    rate.observedSeconds === 0
      ? '尚无流量'
      : rate.perMinute.toFixed(1) +
        '/min' +
        (rate.observedSeconds < 60 ? ' · 观察 ' + rate.observedSeconds + 's' : '');
  const itemId = data?.itemId;

  return (
    <>
      <g
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        className={'factory-edge' + (highlighted ? ' is-highlighted' : '') + (dimmed ? ' is-dimmed' : '')}
      >
        <BaseEdge
          id={id}
          path={edgePath}
          markerEnd={markerEnd}
          style={style}
          interactionWidth={22}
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
            title={itemId ? itemName(itemId) + ' · 最近实际吞吐量' : '最近实际吞吐量'}
          >
            {label}
          </div>
        </EdgeLabelRenderer>
      ) : null}
    </>
  );
});
