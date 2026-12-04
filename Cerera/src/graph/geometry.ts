import { getBezierPath, getSmoothStepPath, getStraightPath, Position, type XYPosition } from '@xyflow/react';
import type { EdgeDirection, EdgeStyle } from './model';

export function connectionPath(style: EdgeStyle, source: XYPosition, target: XYPosition, sourceLeft?: number,
  sourcePosition = Position.Right, targetPosition = Position.Left) {
  const points = { sourceX: source.x, sourceY: source.y, targetX: target.x, targetY: target.y };
  const ends = { ...points, sourcePosition, targetPosition };
  const sameSide = sourcePosition === targetPosition;
  if (style === 'straight') return getStraightPath(points);
  if (style === 'curved') {
    // The library's Bézier collapses to a vertical line for same-side handles in one column.
    if (sameSide) {
      const left = sourcePosition === Position.Left;
      const depth = Math.max(40, Math.min(160, Math.abs(target.y - source.y) * .45));
      const controlX = (left ? Math.min(source.x, target.x) : Math.max(source.x, target.x)) + (left ? -1 : 1) * depth * 4 / 3;
      const lift = Math.max(0, 40 - Math.abs(target.y - source.y));
      const labelX = (source.x + target.x) / 8 + controlX * .75;
      const labelY = (source.y + target.y) / 2 - lift * .75;
      return [`M${source.x},${source.y} C${controlX},${source.y - lift} ${controlX},${target.y - lift} ${target.x},${target.y}`,
        labelX, labelY, Math.abs(labelX - source.x), Math.abs(labelY - source.y)] as const;
    }
    return getBezierPath({ ...ends, curvature: 0.3 });
  }
  // Keep the bend shared when labels start in the same column but have different widths.
  const centerX = sourcePosition === Position.Right && targetPosition === Position.Left && sourceLeft !== undefined && target.x - source.x > 36
    ? Math.min(target.x - 16, Math.max(source.x + 16, (sourceLeft + 82 + target.x) / 2))
    : undefined;
  return getSmoothStepPath({ ...ends, borderRadius: 12, offset: sameSide ? 40 : 16, centerX });
}

export function lineMarkers(direction: EdgeDirection, name: string) {
  return {
    markerStart: direction === 'reverse' || direction === 'both' ? `url(#${name})` : undefined,
    markerEnd: direction === 'forward' || direction === 'both' ? `url(#${name})` : undefined,
  };
}

export const arrow = { width: 8, height: 7, tip: 7.5, middle: 3.5, shape: 'M 0.7 1 L 7.5 3.5 L 0.7 6 Z' };
