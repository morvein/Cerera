import { getBezierPath, getSmoothStepPath, getStraightPath, Position, type XYPosition } from '@xyflow/react';
import type { ConnectionSide, EdgeDirection, EdgeStyle } from './model';

export const sidePosition: Record<ConnectionSide, Position> = { left: Position.Left, right: Position.Right, top: Position.Top, bottom: Position.Bottom };
export function connectionAnchor(box: { x: number; y: number; width: number; height: number }, side: ConnectionSide) {
  return { x: box.x + (side === 'left' ? 0 : side === 'right' ? box.width : box.width / 2),
    y: box.y + (side === 'top' ? 0 : side === 'bottom' ? box.height : box.height / 2) };
}

// These routes contain absolute M/L/Q/C commands. Measure their rounded bends as
// well as straight segments so the label stays halfway along the visible line.
function pathMiddle(path: string): XYPosition {
  const samples: (XYPosition & { distance: number })[] = [];
  for (const command of path.match(/[MLQC][^MLQC]*/g) ?? []) {
    const values = command.slice(1).match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi)!.map(Number);
    const end = { x: values.at(-2)!, y: values.at(-1)! };
    const start = samples.at(-1) ?? { ...end, distance: 0 };
    const kind = command[0];
    const steps = kind === 'C' || kind === 'Q' ? 128 : 1;
    for (let step = 1; step <= steps; step++) {
      const t = step / steps, u = 1 - t;
      const point = kind === 'C'
        ? { x: u ** 3 * start.x + 3 * u * u * t * values[0] + 3 * u * t * t * values[2] + t ** 3 * end.x,
          y: u ** 3 * start.y + 3 * u * u * t * values[1] + 3 * u * t * t * values[3] + t ** 3 * end.y }
        : kind === 'Q'
          ? { x: u * u * start.x + 2 * u * t * values[0] + t * t * end.x,
            y: u * u * start.y + 2 * u * t * values[1] + t * t * end.y }
          : end;
      const previous = samples.at(-1) ?? start;
      samples.push({ ...point, distance: previous.distance + Math.hypot(point.x - previous.x, point.y - previous.y) });
    }
  }
  const middle = samples.at(-1)!.distance / 2;
  for (let index = 1; index < samples.length; index++) {
    const next = samples[index], previous = samples[index - 1];
    if (next.distance < middle) continue;
    const ratio = next.distance === previous.distance ? 0 : (middle - previous.distance) / (next.distance - previous.distance);
    return { x: previous.x + (next.x - previous.x) * ratio, y: previous.y + (next.y - previous.y) * ratio };
  }
  return samples[0];
}

export function connectionPath(style: EdgeStyle, source: XYPosition, target: XYPosition, sourceLeft?: number,
  sourcePosition = Position.Right, targetPosition = Position.Left) {
  const path = connectionRoute(style, source, target, sourceLeft, sourcePosition, targetPosition);
  const middle = pathMiddle(path);
  return [path, middle.x, middle.y, Math.abs(middle.x - source.x), Math.abs(middle.y - source.y)] as const;
}

function connectionRoute(style: EdgeStyle, source: XYPosition, target: XYPosition, sourceLeft?: number,
  sourcePosition = Position.Right, targetPosition = Position.Left) {
  const points = { sourceX: source.x, sourceY: source.y, targetX: target.x, targetY: target.y };
  const ends = { ...points, sourcePosition, targetPosition };
  const sameSide = sourcePosition === targetPosition;
  if (style === 'straight') return getStraightPath(points)[0];
  if (style === 'curved') {
    // The library's Bézier collapses to a vertical line for same-side handles in one column.
    if (sameSide) {
      if (sourcePosition === Position.Top || sourcePosition === Position.Bottom) {
        const top = sourcePosition === Position.Top;
        const depth = Math.max(40, Math.min(160, Math.abs(target.x - source.x) * .45));
        const controlY = (top ? Math.min(source.y, target.y) : Math.max(source.y, target.y)) + (top ? -1 : 1) * depth * 4 / 3;
        const lift = Math.max(0, 40 - Math.abs(target.x - source.x));
        return `M${source.x},${source.y} C${source.x - lift},${controlY} ${target.x - lift},${controlY} ${target.x},${target.y}`;
      }
      const left = sourcePosition === Position.Left;
      const depth = Math.max(40, Math.min(160, Math.abs(target.y - source.y) * .45));
      const controlX = (left ? Math.min(source.x, target.x) : Math.max(source.x, target.x)) + (left ? -1 : 1) * depth * 4 / 3;
      const lift = Math.max(0, 40 - Math.abs(target.y - source.y));
      return `M${source.x},${source.y} C${controlX},${source.y - lift} ${controlX},${target.y - lift} ${target.x},${target.y}`;
    }
    return getBezierPath({ ...ends, curvature: 0.3 })[0];
  }
  // Keep the bend shared when labels start in the same column but have different widths.
  const centerX = sourcePosition === Position.Right && targetPosition === Position.Left && sourceLeft !== undefined && target.x - source.x > 36
    ? Math.min(target.x - 16, Math.max(source.x + 16, (sourceLeft + 82 + target.x) / 2))
    : undefined;
  return getSmoothStepPath({ ...ends, borderRadius: 12, offset: sameSide ? 40 : 16, centerX })[0];
}

export function lineMarkers(direction: EdgeDirection, name: string) {
  return {
    markerStart: direction === 'reverse' || direction === 'both' ? `url(#${name})` : undefined,
    markerEnd: direction === 'forward' || direction === 'both' ? `url(#${name})` : undefined,
  };
}

export const arrow = { width: 8, height: 7, tip: 7.5, middle: 3.5, shape: 'M 0.7 1 L 7.5 3.5 L 0.7 6 Z' };
