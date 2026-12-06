import type { Edge, Node, Viewport, XYPosition } from '@xyflow/react';
import type { TextColorRange } from '../../desktop/board-text-ranges.mjs';
export type { TextColorRange };

export const entityTypes = [
  'Person', 'Organization', 'Username', 'Email', 'Phone Number', 'Domain', 'IP Address',
  'Social Account', 'Crypto Wallet', 'Transaction', 'Location', 'Document', 'Event', 'Note', 'Custom Entity',
] as const;

export type BoardTone = 'slate' | 'sand' | 'mint' | 'lilac' | 'clay';
export type BoardShape = 'rectangle' | 'ellipse' | 'diamond';
export type BoardTextStyle = {
  fontFamily: string; fontSize: number; bold: boolean; italic: boolean; underline: boolean;
  align: 'left' | 'center' | 'right'; lineHeight: number; color: string; highlight: string;
};

export type GraphNode = {
  id: string;
  kind: 'label' | 'entity' | 'group' | 'frame' | 'sticky' | 'shape' | 'ink' | 'image' | 'file' | 'link';
  position: XYPosition;
  label: string;
  description: string;
  entityType: string;
  parentId?: string;
  width?: number;
  height?: number;
  tone?: BoardTone;
  shape?: BoardShape;
  points?: XYPosition[];
  assetId?: string;
  url?: string;
  entityId?: string;
  sourceIds?: string[];
  textStyle?: BoardTextStyle;
  textRanges?: TextColorRange[];
  locked?: boolean;
};
export type EdgeStyle = 'orthogonal' | 'straight' | 'curved';
export type EdgeDirection = 'forward' | 'reverse' | 'both' | 'none';
export type ConnectionSide = 'left' | 'right' | 'top' | 'bottom';
export type BoardGrid = 'dots' | 'lines' | 'none';
export function connectionSide(value: string | null | undefined, fallback: ConnectionSide): ConnectionSide {
  return value === 'left' || value === 'right' || value === 'top' || value === 'bottom' ? value : fallback;
}
export type GraphEdge = {
  id: string;
  source: string;
  target: string;
  style: EdgeStyle;
  direction: EdgeDirection;
  dashed: boolean;
  label: string;
  sourceSide?: ConnectionSide;
  targetSide?: ConnectionSide;
  strokeWidth?: number;
};
export const defaultConnectionWidth = 1.25;
export const connectionWidths = [.5, 1, 1.25, 1.5, 2, 3, 4, 6, 8, 12];
export type ConnectionAppearance = Pick<GraphEdge, 'style' | 'direction' | 'dashed'> & { strokeWidth: number };
export const defaultConnectionStyle: ConnectionAppearance = { style: 'orthogonal', direction: 'forward', dashed: false, strokeWidth: defaultConnectionWidth };
export function connectionAppearance(edge: GraphEdge): ConnectionAppearance {
  return { style: edge.style, direction: edge.direction, dashed: edge.dashed, strokeWidth: edge.strokeWidth ?? defaultConnectionWidth };
}
export type GraphContent = { nodes: GraphNode[]; edges: GraphEdge[] };
export type GraphSnapshot = GraphContent & { viewport: Viewport; snap?: boolean; grid?: BoardGrid };
export type GraphSummary = { id: string; title: string; updatedAt: string; nodeCount: number; connectionCount: number; folder?: string; favorite?: boolean };
export type GraphDocument = GraphSummary & { revision: number; snapshot: GraphSnapshot };
export type ExportFormat = 'png' | 'svg' | 'json';
export type BoardFile = { id: string; name: string; size: number; mime: string; sha256?: string; folder?: string; favorite?: boolean };
export type BoardFileData = BoardFile & { data: Uint8Array };
export type BoardUpload = { name: string; data: Uint8Array };
export type BoardClipboard = { kind: 'selection'; token: string } | { kind: 'image'; data: Uint8Array } | { kind: 'text'; text: string };

export type CanvasNode = Node<GraphNode, 'evidence' | 'container' | 'boardPiece' | 'ink' | 'media'>;
export type CanvasEdge = Edge<GraphEdge, 'connection'>;

export function isContainer(node: GraphNode) {
  return node.kind === 'frame' || node.kind === 'group';
}

export function isBoardPiece(node: GraphNode) {
  return node.kind === 'sticky' || node.kind === 'shape';
}

export function isMedia(node: GraphNode) {
  return node.kind === 'image' || node.kind === 'file' || node.kind === 'link';
}

export const canConnect = (node: GraphNode) => !isContainer(node) && node.kind !== 'ink';

export function nodeName(node: GraphNode) {
  return node.label || (node.kind === 'sticky' ? 'Sticky note' : node.kind === 'ink' ? 'Pen stroke' : node.kind === 'shape' ? 'Shape' : 'Text');
}

export function nodeSize(node: GraphNode) {
  if (isContainer(node)) return { width: node.width ?? 270, height: node.height ?? 158 };
  if (isMedia(node)) return { width: node.width ?? 272, height: node.height ?? 94 };
  if (isBoardPiece(node) || node.kind === 'ink') return { width: node.width ?? 170, height: node.height ?? 140 };
  if (node.kind === 'entity') return { width: Math.min(255, Math.max(142, node.label.length * 7.5 + 53)), height: 46 };
  return { width: node.width ?? Math.min(320, Math.max(160, node.label.length * 8.4 + 8)), height: node.height ?? 34 };
}

export function absolutePoint(node: GraphNode, byId: Map<string, GraphNode>) {
  const parent = node.parentId ? byId.get(node.parentId) : undefined;
  return { x: node.position.x + (parent?.position.x ?? 0), y: node.position.y + (parent?.position.y ?? 0) };
}

export function canvasNodes(nodes: GraphNode[], selected = new Set<string>()): CanvasNode[] {
  return [...nodes.filter(isContainer), ...nodes.filter((node) => !isContainer(node))].map((node) => ({
    id: node.id, type: isContainer(node) ? 'container' : isBoardPiece(node) ? 'boardPiece' : isMedia(node) ? 'media' : node.kind === 'ink' ? 'ink' : 'evidence', parentId: node.parentId,
    position: node.position, data: node, ...nodeSize(node), selected: selected.has(node.id),
    dragHandle: isContainer(node) ? '.graph-container-title' : undefined, connectable: canConnect(node),
    ariaLabel: nodeName(node),
    ...(node.locked ? { draggable: false } : {}),
  }));
}

export function canvasEdges(edges: GraphEdge[], selected = new Set<string>()): CanvasEdge[] {
  return edges.map((edge) => ({
    id: edge.id, source: edge.source, target: edge.target, type: 'connection', data: edge,
    sourceHandle: edge.sourceSide ?? 'right', targetHandle: edge.targetSide ?? 'left',
    selected: selected.has(edge.id), ariaLabel: edge.label || 'Graph connection',
    reconnectable: selected.has(edge.id),
  }));
}

export function graphContent(nodes: CanvasNode[], edges: CanvasEdge[]): GraphContent {
  return {
    nodes: nodes.map((node) => ({ ...node.data, position: node.position, ...(isContainer(node.data) || isBoardPiece(node.data) || isMedia(node.data) || node.data.kind === 'label'
      ? { width: node.width ?? node.data.width, height: node.height ?? node.data.height } : {}) })),
    edges: edges.flatMap((edge) => edge.data ? [edge.data] : []),
  };
}

export function selectedContent(content: GraphContent, ids: Set<string>): GraphContent {
  const byId = new Map(content.nodes.map((node) => [node.id, node]));
  const nodes = content.nodes.filter((node) => ids.has(node.id) || (node.parentId && ids.has(node.parentId)))
    .map((node) => node.parentId && !ids.has(node.parentId)
      ? { ...node, parentId: undefined, position: absolutePoint(node, byId) } : node);
  const included = new Set(nodes.map((node) => node.id));
  return { nodes, edges: content.edges.filter((edge) => included.has(edge.source) && included.has(edge.target)) };
}

export function pasteContent(fragment: GraphContent, offset: XYPosition): GraphContent {
  const ids = new Map(fragment.nodes.map((node) => [node.id, crypto.randomUUID()]));
  return {
    nodes: fragment.nodes.map((node) => ({ ...node, id: ids.get(node.id)!,
      position: node.parentId ? node.position : { x: node.position.x + offset.x, y: node.position.y + offset.y },
      parentId: node.parentId ? ids.get(node.parentId) : undefined,
    })),
    edges: fragment.edges.map((edge) => ({ ...edge, id: crypto.randomUUID(), source: ids.get(edge.source)!, target: ids.get(edge.target)! })),
  };
}

export function pasteContentAt(fragment: GraphContent, point: XYPosition): GraphContent {
  const roots = fragment.nodes.filter((node) => !node.parentId);
  if (!roots.length) return { nodes: [], edges: [] };
  return pasteContent(fragment, {
    x: point.x - Math.min(...roots.map((node) => node.position.x)),
    y: point.y - Math.min(...roots.map((node) => node.position.y)),
  });
}
