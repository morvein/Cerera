// Localized interface
import { t, useLanguage } from "../i18n";
import { useRef, type PointerEvent } from 'react';
import type { XYPosition } from '@xyflow/react';
import type { BoardTone, GraphNode } from './model';

export function inkNode(points: XYPosition[], tone: BoardTone): GraphNode {
  const x = Math.min(...points.map((point) => point.x)) - 3;
  const y = Math.min(...points.map((point) => point.y)) - 3;
  const width = Math.max(...points.map((point) => point.x)) - x + 3;
  const height = Math.max(...points.map((point) => point.y)) - y + 3;
  return { id: crypto.randomUUID(), kind: 'ink', label: '', description: '', entityType: '', tone, position: { x, y }, width, height,
    points: points.map((point) => ({ x: point.x - x, y: point.y - y })),
  };
}

export function BoardPen({ color, onStroke }: { color: string; onStroke: (points: XYPosition[]) => void }) {
  useLanguage();
  const active = useRef<{ id: number; points: XYPosition[]; left: number; top: number } | null>(null);
  const line = useRef<SVGPolylineElement>(null);

  function append(event: PointerEvent<HTMLDivElement>) {
    const stroke = active.current;
    if (!stroke || stroke.id !== event.pointerId || stroke.points.length >= 1600) return;
    const point = { x: event.clientX, y: event.clientY };
    const last = stroke.points.at(-1);
    if (last && Math.hypot(last.x - point.x, last.y - point.y) < 2) return;
    stroke.points.push(point);
    line.current?.setAttribute('points', stroke.points.map(({ x, y }) => `${x - stroke.left},${y - stroke.top}`).join(' '));
  }

  function finish(event: PointerEvent<HTMLDivElement>, commit: boolean) {
    const stroke = active.current;
    if (!stroke || stroke.id !== event.pointerId) return;
    if (commit) append(event);
    active.current = null;
    line.current?.removeAttribute('points');
    if (commit && stroke.points.length >= 2) onStroke(stroke.points);
  }

  return <div className="board-pen-layer" aria-label={t("Freehand drawing area")} onPointerDown={(event) => {
    if (!event.isPrimary || event.button !== 0) return;
    const { left, top } = event.currentTarget.getBoundingClientRect();
    active.current = { id: event.pointerId, points: [], left, top };
    event.currentTarget.setPointerCapture(event.pointerId);
    append(event);
  }} onPointerMove={append} onPointerUp={(event) => finish(event, true)} onPointerCancel={(event) => finish(event, false)}
  onLostPointerCapture={(event) => finish(event, false)}>
    <svg aria-hidden="true"><polyline ref={line} fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
  </div>;
}
