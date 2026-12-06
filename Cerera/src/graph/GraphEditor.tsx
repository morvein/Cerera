// Localized interface
import { t, useLanguage } from "../i18n";
import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import {
  Background, BackgroundVariant, ConnectionLineType, ConnectionMode, MiniMap, ReactFlow, SelectionMode, ViewportPortal, useReactFlow,
  type EdgeChangeset, type NodeChangeset, type Viewport, type XYPosition,
} from '@xyflow/react';
import {
  BoxSelect, ContactRound, Copy, Crosshair, Focus, Frame, Globe2, Layers3, Link2, Map as MapIcon, Maximize2, Minimize2, Minus, MoveHorizontal, MoveVertical, Paperclip, Pencil, Plus, StickyNote, Trash2, Type, Workflow, X,
} from 'lucide-react';
import { api, errorText, type Theme } from '../api';
import type { WorkspaceRecord } from '../records/types';
import { Dialog } from '../ui';
import { BoardPen, inkNode } from './BoardPen';
import { alignDraggedNodes, type AlignmentGuide } from './alignment';
import { BoardTools, ToneChoices, tools, type BoardTool } from './BoardTools';
import { boardColor, boardShapes } from './boardStyle';
import { ConnectionMenu } from './ConnectionMenu';
import { ProcessDiagramDialog } from './ProcessDiagramDialog';
import { BoardLinkDialog, GraphNameDialog, NodeDialog } from './dialogs';
import { BoardElements, GraphArrow, graphEdgeTypes, graphNodeTypes } from './elements';
import { graphPng, graphSvg } from './exportImage';
import { exportImages, fileDescription, parseBoardLink, uploads } from './media';
import { MediaActions } from './MediaNode';
import {
  absolutePoint, canConnect, canvasEdges, canvasNodes, connectionAppearance, connectionSide, defaultConnectionStyle, graphContent, isBoardPiece, isContainer, isMedia, nodeSize, pasteContent, pasteContentAt, selectedContent,
  type BoardFile, type BoardGrid, type BoardShape, type BoardTextStyle, type BoardTone, type CanvasEdge, type CanvasNode, type ConnectionAppearance, type ConnectionSide, type ExportFormat, type GraphContent, type GraphDocument, type GraphEdge, type GraphNode,
} from './model';
import { useGraphSave, type RegisterGraphSave } from './useGraphSave';
import { TextToolbar } from './TextToolbar';
import { defaultTextStyle } from './textStyle';
import type { ColorSelection, TextColorController } from './CanvasTextEditor';
import { rebaseTextRanges } from '../../desktop/board-text-ranges.mjs';

type MenuTarget = { kind: 'edge' | 'node'; id: string } | { kind: 'pane'; position: XYPosition };
type Menu = MenuTarget & { point: XYPosition };
type Draft = { node: GraphNode; editing: boolean };
type LinkDraft = { point: XYPosition; node?: GraphNode };
const textInputSelector = 'input, textarea, select, [contenteditable="true"], dialog';
// XYFlow 13 treats numeric padding as pixels; reserve room for canvas tools.
const boardFitPadding = { top: 64, right: 64, bottom: 140, left: 100 };
type Props = {
  caseId: string; graph: GraphDocument; theme: Theme; registerSave: RegisterGraphSave;
  canvasTextStyle?: BoardTextStyle; onTextStyle: (style: BoardTextStyle) => void;
  canvasConnectionStyle?: ConnectionAppearance; onConnectionStyle: (style: ConnectionAppearance) => void;
  onSaved: Parameters<typeof useGraphSave>[2]; onNotice: (message: string, error?: boolean) => void;
  caseTitle: string; boardControls: ReactNode; focused: boolean; onFocusMode: () => void;
  records: WorkspaceRecord[]; onOpenRecord: (item: WorkspaceRecord) => void;
};

export function GraphEditor({ caseId, caseTitle, graph, theme, canvasTextStyle, onTextStyle, canvasConnectionStyle, onConnectionStyle, registerSave, onSaved, onNotice, boardControls, focused, onFocusMode, records, onOpenRecord }: Props) {
  useLanguage();
  const flow = useReactFlow<CanvasNode, CanvasEdge>();
  const pane = useRef<HTMLDivElement>(null);
  const contextMenuRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState(() => ({ nodes: canvasNodes(graph.snapshot.nodes), edges: canvasEdges(graph.snapshot.edges) }));
  const live = useRef(view);
  const content = useRef<GraphContent>({ nodes: graph.snapshot.nodes, edges: graph.snapshot.edges });
  const viewport = useRef(graph.snapshot.viewport);
  const [zoom, setZoom] = useState(viewport.current.zoom);
  const [title, setTitle] = useState(graph.title);
  const [tool, setTool] = useState<BoardTool>('select');
  const newTextStyle = useRef<BoardTextStyle>({ ...defaultTextStyle, fontSize: 20, ...canvasTextStyle });
  const newConnectionStyle = useRef(canvasConnectionStyle);
  const [tone, setTone] = useState<BoardTone>('sand');
  const [shape, setShape] = useState<BoardShape>('rectangle');
  const [minimap, showMinimap] = useState(true);
  const [outline, showOutline] = useState(false);
  const [snap, setSnap] = useState(graph.snapshot.snap === true);
  const [grid, setGrid] = useState<BoardGrid>(graph.snapshot.grid ?? 'dots');
  const [diagramOpen, setDiagramOpen] = useState(false);
  const [guides, setGuides] = useState<AlignmentGuide[]>([]);
  const ignoreAlignment = useRef(false);
  const [editing, setEditing] = useState<string | null>(null);
  const inlineText = useRef<GraphNode | null>(null);
  const textColorController = useRef<{ id: string; controller: TextColorController } | null>(null);
  const [colorSelection, setColorSelection] = useState<(ColorSelection & { id: string }) | null>(null);
  const registerTextEditor = useCallback((id: string, controller: TextColorController) => {
    textColorController.current = { id, controller };
    return () => {
      if (textColorController.current?.controller === controller) textColorController.current = null;
      setColorSelection(current => current?.id === id ? null : current);
    };
  }, []);
  const selectText = useCallback((id: string, selection: ColorSelection | null) => {
    setColorSelection(current => selection ? current?.id === id && current.color === selection.color && current.highlight === selection.highlight ? current : { id, ...selection }
      : current?.id === id ? null : current);
  }, []);
  const finishInline = useRef<() => void>(() => {});
  const textChanged = useRef(false);
  const [source, setSource] = useState<string | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [linkDraft, setLinkDraft] = useState<LinkDraft | null>(null);
  const [recordLinks, setRecordLinks] = useState<GraphNode | null>(null);
  const pendingImport = useRef<Promise<void> | null>(null);
  const appendLatest = useRef<(nodes: GraphNode[]) => void>(() => {});
  const pointer = useRef<XYPosition | null>(null);
  const history = useRef({ undo: [] as GraphContent[], redo: [] as GraphContent[] });
  const clipboard = useRef<{ token: string; content: GraphContent } | null>(null);
  const registerWithText = useCallback<RegisterGraphSave>((save) => registerSave(async () => {
    finishInline.current();
    await pendingImport.current;
    return save();
  }), [registerSave]);
  const { state, enqueue, flush } = useGraphSave(caseId, graph, onSaved, registerWithText);

  useEffect(() => { pane.current?.focus({ preventScroll: true }); }, []);

  useEffect(() => {
    if (!menu) return;
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !contextMenuRef.current?.contains(event.target)) setMenu(null);
    }
    document.addEventListener('pointerdown', dismiss, true);
    return () => document.removeEventListener('pointerdown', dismiss, true);
  }, [menu]);

  function render(next: typeof view) { live.current = next; setView(next); }
  const selectedNodes = () => new Set(live.current.nodes.filter((node) => node.selected).map((node) => node.id));
  const selectedEdges = () => new Set(live.current.edges.filter((edge) => edge.selected).map((edge) => edge.id));

  function persist(next: GraphContent, remember = true) {
    if (remember) {
      history.current.undo = [...history.current.undo.slice(-34), content.current];
      history.current.redo = [];
    }
    content.current = next;
    enqueue(title, { ...next, viewport: viewport.current, snap, grid });
  }

  function apply(next: GraphContent, select = selectedNodes(), edges = selectedEdges(), remember = true) {
    if (next.nodes.length > 1000 || next.edges.length > 4000) {
      onNotice('This graph has reached its node or connection limit.', true);
      return;
    }
    persist(next, remember);
    render({ nodes: canvasNodes(next.nodes, select), edges: canvasEdges(next.edges, edges) });
  }

  function travel(direction: 'undo' | 'redo') {
    const next = history.current[direction].pop();
    if (!next) return;
    history.current[direction === 'undo' ? 'redo' : 'undo'].push(content.current);
    setMenu(null);
    setSource(null);
    setEditing(null);
    inlineText.current = null;
    apply(next, new Set(), new Set(), false);
  }

  function persistPositions(nodes: CanvasNode[]) {
    const previous = new Map(content.current.nodes.map((node) => [node.id, node]));
    if (nodes.some((node) => {
      const prior = previous.get(node.id);
      return prior && (prior.position.x !== node.position.x || prior.position.y !== node.position.y
        || ((isBoardPiece(prior) || isContainer(prior) || isMedia(prior) || prior.kind === 'label') && (node.width !== nodeSize(prior).width || node.height !== nodeSize(prior).height)));
    })) {
      const next = graphContent(nodes, live.current.edges);
      const pendingId = inlineText.current?.id;
      const editingNode = pendingId ? previous.get(pendingId) : undefined;
      const storedNodes = next.nodes.flatMap((node) => node.id === pendingId ? editingNode ? [editingNode] : [] : [node]);
      persist({ ...next, nodes: storedNodes });
    }
  }

  function nodeChanges(changes: NodeChangeset<CanvasNode>) {
    let nodes = changes.applyTo(live.current.nodes);
    const positions = changes.getByType('position');
    const dragging = positions.filter(change => change.dragging !== undefined);
    if (dragging.length) {
      const moving = new Set(dragging.map(change => change.id));
      const aligned = ignoreAlignment.current ? { nodes, guides: [] } : alignDraggedNodes(nodes, moving, 6 / flow.getZoom());
      nodes = aligned.nodes;
      setGuides(dragging.some(change => change.dragging) ? aligned.guides : []);
    }
    const pending = inlineText.current;
    if (pending) nodes = nodes.map(node => {
      if (node.id !== pending.id) return node;
      const data = { ...pending, position: node.position, width: node.width, height: node.height };
      inlineText.current = data;
      return { ...node, data };
    });
    render({ ...live.current, nodes });
    const resized = changes.getByType('dimensions').some((change) => change.resizing === false);
    const moved = positions.some((change) => change.dragging !== true);
    if (resized || (moved && !nodes.some((node) => node.resizing))) persistPositions(nodes);
  }

  function edgeChanges(changes: EdgeChangeset<CanvasEdge>) {
    const edges = changes.applyTo(live.current.edges).map(edge => ({ ...edge, reconnectable: Boolean(edge.selected) }));
    render({ ...live.current, edges });
  }

  function moveViewport(next: Viewport) {
    const previous = viewport.current;
    if (previous.x === next.x && previous.y === next.y && previous.zoom === next.zoom) return;
    viewport.current = next;
    setZoom(next.zoom);
    enqueue(title, { ...content.current, viewport: next, snap, grid });
  }

  function chooseTool(next: BoardTool) {
    setGuides([]);
    if (next === 'sticky' && tool !== 'sticky') setTone('sand');
    if ((next === 'shape' || next === 'pen') && tool !== next) setTone('slate');
    finishEditing(); setTool(next); setSource(null); setMenu(null);
    pane.current?.focus({ preventScroll: true });
  }

  function toggleSnap() {
    setSnap(!snap);
    enqueue(title, { ...content.current, viewport: viewport.current, snap: !snap, grid });
  }

  function location(point: XYPosition, parent?: CanvasNode) {
    return parent ? { parentId: parent.id, position: { x: point.x - parent.position.x, y: point.y - parent.position.y } } : { position: point };
  }

  function addNode(position: XYPosition, kind: 'entity' | 'frame', parent?: CanvasNode) {
    setMenu(null);
    setDraft({ editing: false, node: { id: crypto.randomUUID(), kind, ...location(position, parent), label: kind === 'frame' ? 'Frame' : '', description: '', entityType: kind === 'entity' ? 'Note' : '' } });
  }

  function addAtCenter() {
    const area = pane.current?.getBoundingClientRect();
    if (area) placeText(flow.screenToFlowPosition({ x: area.left + area.width / 2 - 55, y: area.top + area.height / 2 }));
  }

  function startText(id: string, newNode = false) { textChanged.current = newNode; setEditing(id); }

  function showInline(node: GraphNode) {
    inlineText.current = node;
    const existing = live.current.nodes.find((item) => item.id === node.id);
    const item = existing ?? canvasNodes([node])[0];
    const typing = { ...item, data: node, ...nodeSize(node), selected: true, connectable: false, draggable: false };
    const nodes = live.current.nodes.map((current) => current.id === node.id ? typing : current.selected ? { ...current, selected: false } : current);
    if (!existing) nodes.push(typing);
    render({ ...live.current, nodes });
  }

  function placeText(point: XYPosition, parent?: CanvasNode) {
    if (content.current.nodes.length >= 1000) { onNotice('This board has reached its object limit.', true); return; }
    const node: GraphNode = { id: crypto.randomUUID(), kind: 'label', ...location({ x: point.x - 2, y: point.y - 16 }, parent), label: '', description: '', entityType: '',
      width: 220, height: Math.max(34, newTextStyle.current.fontSize * newTextStyle.current.lineHeight + 4), textStyle: { ...newTextStyle.current } };
    setMenu(null);
    setTool('select');
    showInline(node);
    setEditing(node.id);
  }

  function settleInline(commit: boolean) {
    const node = inlineText.current;
    if (!node) return;
    inlineText.current = null;
    const prior = content.current.nodes.find((item) => item.id === node.id);
    const label = node.label;
    const saved = { ...node, label };
    if (!commit || !label.trim() || JSON.stringify(prior) === JSON.stringify(saved)) {
      render({ ...live.current, nodes: canvasNodes(content.current.nodes, selectedNodes()) });
      return;
    }
    const nodes = prior ? content.current.nodes.map((item) => item.id === node.id ? saved : item) : [...content.current.nodes, saved];
    apply({ ...content.current, nodes });
  }

  function finishEditing() { settleInline(true); setEditing(null); }
  function cancelEditing() { settleInline(false); setEditing(null); }
  finishInline.current = finishEditing;

  function editLabel(id: string, label: string) {
    if (inlineText.current?.id === id) { showInline({ ...inlineText.current, label }); return; }
    const previous = content.current;
    apply({ ...previous, nodes: previous.nodes.map((node) => node.id === id ? { ...node, label } : node) }, undefined, undefined, !textChanged.current);
    textChanged.current = true;
  }

  function editText(id: string, changes: Partial<GraphNode>) {
    if (changes.textStyle) {
      newTextStyle.current = { ...changes.textStyle };
      onTextStyle(newTextStyle.current);
    }
    const prior = inlineText.current?.id === id ? inlineText.current : content.current.nodes.find(node => node.id === id);
    if (prior?.textRanges && changes.label !== undefined && changes.textRanges === undefined) {
      changes = { ...changes, textRanges: rebaseTextRanges(prior.label, changes.label, prior.textRanges) };
    }
    if (inlineText.current?.id === id) {
      showInline({ ...inlineText.current, ...changes });
      if (changes.locked) finishEditing();
      return;
    }
    apply({ ...content.current, nodes: content.current.nodes.map(node => node.id === id ? { ...node, ...changes } : node) });
  }

  function editNode(node: GraphNode) {
    setMenu(null);
    if (node.locked) return;
    if (isBoardPiece(node)) startText(node.id);
    else if (node.kind === 'link') setLinkDraft({ point: node.position, node });
    else if (node.kind === 'label') {
      const current = content.current.nodes.find((item) => item.id === node.id) ?? node;
      showInline(current);
      setEditing(current.id);
    } else if (node.kind !== 'ink' && !isMedia(node)) showProperties(node);
  }

  function showProperties(node: GraphNode) {
    setMenu(null);
    setDraft({ editing: true, node: content.current.nodes.find((item) => item.id === node.id) ?? node });
  }

  function placePiece(kind: 'sticky' | 'shape', position: XYPosition, pieceTone = tone, parent?: CanvasNode) {
    if (content.current.nodes.length >= 1000) { onNotice('This board has reached its object limit.', true); return; }
    const sticky = kind === 'sticky';
    const node: GraphNode = {
      id: crypto.randomUUID(), kind, ...location(position, parent), label: '', description: '', entityType: '', tone: pieceTone,
      width: sticky ? 164 : 158, height: sticky ? 146 : shape === 'diamond' ? 116 : 84,
      ...(!sticky ? { shape } : {}),
    };
    apply({ ...content.current, nodes: [...content.current.nodes, node] }, new Set([node.id]), new Set());
    setMenu(null); setTool('select'); startText(node.id, true);
  }

  function drawStroke(screenPoints: XYPosition[]) {
    const stroke = inkNode(screenPoints.map((point) => flow.screenToFlowPosition(point, { snapToGrid: false })), tone);
    apply({ ...content.current, nodes: [...content.current.nodes, stroke] }, new Set(), new Set());
  }

  function placeAt(event: { clientX: number; clientY: number }, parent?: CanvasNode) {
    const position = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }, { snapToGrid: snap });
    if (tool === 'text') placeText(position, parent);
    else if (tool === 'entity') addNode(position, 'entity', parent);
    else if (tool === 'frame' && !parent) addNode(position, 'frame');
    else if (tool === 'sticky' || tool === 'shape') placePiece(tool, position, tone, parent);
    else setSource(null);
  }

  function updateSelection(changes: Partial<Pick<GraphNode, 'tone' | 'shape'>>, ids: Set<string>) {
    const previous = content.current;
    apply({ ...previous, nodes: previous.nodes.map((node) => ids.has(node.id) ? { ...node, ...changes } : node) });
  }

  function addConnection(start: string, end: string, sourceSide: ConnectionSide = 'right', targetSide: ConnectionSide = 'left') {
    if (start === end || content.current.edges.some((edge) => edge.source === start && edge.target === end)) return;
    const edge: GraphEdge = { id: crypto.randomUUID(), source: start, target: end, sourceSide, targetSide, ...(newConnectionStyle.current ?? defaultConnectionStyle), label: '' };
    apply({ ...content.current, edges: [...content.current.edges, edge] }, new Set(), new Set([edge.id]));
    setSource(null);
  }

  function rememberConnectionStyle(edge: GraphEdge) {
    const appearance = connectionAppearance(edge);
    newConnectionStyle.current = appearance;
    onConnectionStyle(appearance);
  }

  function deleteSelection(ids: Set<string>, edgeIds = new Set<string>()) {
    if (!ids.size && !edgeIds.size) return;
    const previous = content.current;
    const byId = new Map(previous.nodes.map((node) => [node.id, node]));
    const nodes = previous.nodes.filter((node) => !ids.has(node.id)).map((node) => node.parentId && ids.has(node.parentId)
      ? { ...node, parentId: undefined, position: absolutePoint(node, byId) } : node);
    apply({ nodes, edges: previous.edges.filter((edge) => !edgeIds.has(edge.id) && !ids.has(edge.source) && !ids.has(edge.target)) }, new Set(), new Set());
    setMenu(null);
    setSource(null);
  }

  function groupSelection() {
    const ids = selectedNodes();
    const picked = content.current.nodes.filter((node) => ids.has(node.id) && !node.parentId && !isContainer(node));
    if (picked.length < 2) return;
    const x = Math.min(...picked.map((node) => node.position.x)) - 18;
    const y = Math.min(...picked.map((node) => node.position.y)) - 36;
    const width = Math.max(...picked.map((node) => node.position.x + nodeSize(node).width)) - x + 18;
    const height = Math.max(...picked.map((node) => node.position.y + nodeSize(node).height)) - y + 16;
    if (width > 40000 || height > 40000) { onNotice('Move the selected nodes closer together before grouping.', true); return; }
    const group: GraphNode = { id: crypto.randomUUID(), kind: 'group', label: 'Group', position: { x, y }, width, height, description: '', entityType: '' };
    const grouped = new Set(picked.map((node) => node.id));
    apply({ ...content.current, nodes: [group, ...content.current.nodes.map((node) => grouped.has(node.id)
      ? { ...node, parentId: group.id, position: { x: node.position.x - x, y: node.position.y - y } } : node)] }, new Set([group.id]), new Set());
  }

  function alignSelection(axis: 'x' | 'y') {
    const ids = selectedNodes();
    const previous = content.current;
    const picked = previous.nodes.filter((node) => ids.has(node.id) && !isContainer(node));
    if (picked.length < 2) return;
    const byId = new Map(previous.nodes.map((node) => [node.id, node]));
    const position = Math.min(...picked.map((node) => absolutePoint(node, byId)[axis]));
    apply({ ...previous, nodes: previous.nodes.map((node) => {
      if (!ids.has(node.id) || isContainer(node)) return node;
      const parent = node.parentId ? byId.get(node.parentId) : undefined;
      return { ...node, position: { ...node.position, [axis]: position - (parent?.position[axis] ?? 0) } };
    }) });
    setMenu(null);
  }

  function insert(fragment: GraphContent, point?: XYPosition) {
    if (!fragment.nodes.length) return;
    const pasted = point ? pasteContentAt(fragment, point) : pasteContent(fragment, { x: 30, y: 30 });
    apply({ nodes: [...content.current.nodes, ...pasted.nodes], edges: [...content.current.edges, ...pasted.edges] }, new Set(pasted.nodes.map((node) => node.id)), new Set());
    setMenu(null);
  }

  function addDiagram(fragment: GraphContent) {
    if (content.current.nodes.length + fragment.nodes.length > 1000 || content.current.edges.length + fragment.edges.length > 4000) {
      onNotice('This graph has reached its node or connection limit.', true);
      return;
    }
    const point = insertionPoint(false);
    const byId = new Map(content.current.nodes.map(node => [node.id, node]));
    if (byId.size) point.y = Math.max(point.y, ...content.current.nodes.map(node => absolutePoint(node, byId).y + nodeSize(node).height + 100));
    const pasted = pasteContentAt(fragment, point);
    apply({ nodes: [...content.current.nodes, ...pasted.nodes], edges: [...content.current.edges, ...pasted.edges] }, new Set(), new Set());
    setGrid('lines');
    enqueue(title, { ...content.current, viewport: viewport.current, snap, grid: 'lines' });
    setDiagramOpen(false);
    setTool('select');
    requestAnimationFrame(() => void flow.fitView({ nodes: pasted.nodes.map(node => ({ id: node.id })), padding: boardFitPadding, maxZoom: 1.2 }));
  }

  function insertionPoint(usePointer = true) {
    const rect = pane.current?.getBoundingClientRect();
    if (!rect) return { x: 150, y: 120 };
    const current = usePointer ? pointer.current : null;
    const inside = current && current.x >= rect.left + 64 && current.x <= rect.right - 12 && current.y >= rect.top && current.y <= rect.bottom - 12;
    return flow.screenToFlowPosition(inside ? current : { x: rect.left + rect.width * .43, y: rect.top + rect.height * .38 }, { snapToGrid: snap });
  }

  function appendObjects(nodes: GraphNode[]) {
    if (!nodes.length) return;
    apply({ ...content.current, nodes: [...content.current.nodes, ...nodes] }, new Set(nodes.map((node) => node.id)), new Set());
    setMenu(null);
    setTool('select');
  }
  appendLatest.current = appendObjects;

  function addLink(url: URL, point: XYPosition, label = '', saved?: GraphNode) {
    const name = label || url.host.slice(0, 100);
    if (saved) {
      const nodes = content.current.nodes.map((node) => node.id === saved.id ? { ...node, label: name, url: url.href } : node);
      apply({ ...content.current, nodes });
    } else {
      appendObjects([{ id: crypto.randomUUID(), kind: 'link', position: point, label: name, url: url.href, description: '', entityType: '', width: 264, height: 76 }]);
    }
  }

  function runInsertion(work: () => Promise<void>) {
    if (pendingImport.current) return;
    finishEditing();
    setImporting(true);
    pendingImport.current = Promise.resolve().then(work).catch((error) => onNotice(errorText(error), true))
      .finally(() => { pendingImport.current = null; setImporting(false); });
  }

  function appendFiles(files: BoardFile[], point: XYPosition) {
    if (content.current.nodes.length + files.length > 1000) throw new Error('There is not enough room for these files on this board.');
    appendLatest.current(files.map((file, index) => {
      const image = file.mime.startsWith('image/');
      return { id: crypto.randomUUID(), kind: image ? 'image' : 'file', assetId: file.id, label: file.name.slice(0, 100),
        description: fileDescription(file), entityType: '', width: image ? 312 : 264, height: image ? 228 : 76,
        position: { x: point.x + (index % 2) * 332, y: point.y + Math.floor(index / 2) * 246 } };
    }));
  }

  function importFiles(load: () => Promise<BoardFile[]>, point: XYPosition) {
    runInsertion(async () => appendFiles(await load(), point));
  }

  function pasteText(text: string, point: XYPosition) {
    const value = text.trim();
    if (!value) return;
    if (/^(https?:\/\/|www\.)\S+$/i.test(value)) {
      const link = parseBoardLink(value);
      if (link) { addLink(link, point); return; }
      onNotice('Enter a valid HTTP or HTTPS link without embedded credentials.', true);
      return;
    }
    if (value.length > 12000) { onNotice('Paste up to 12,000 characters in one text block.', true); return; }
    const lines = value.split(/\r?\n/).reduce((count, line) => count + Math.max(1, Math.ceil(line.length / 28)), 0);
    appendObjects([{ id: crypto.randomUUID(), kind: 'label', position: point, label: value, description: '', entityType: '',
      width: 320, height: Math.max(34, lines * newTextStyle.current.fontSize * newTextStyle.current.lineHeight + 4), textStyle: { ...newTextStyle.current } }]);
  }

  function copyToClipboard() {
    const picked = selectedContent(content.current, selectedNodes());
    if (!picked.nodes.length) return;
    const token = crypto.randomUUID();
    clipboard.current = { token, content: picked };
    void api.copyBoardSelection(token).catch((error) => onNotice(errorText(error), true));
  }

  function pasteFromClipboard(point = insertionPoint()) {
    runInsertion(async () => {
      const value = await api.readBoardClipboard();
      if (value.kind === 'selection') {
        if (clipboard.current?.token === value.token) insert(clipboard.current.content, point);
        else onNotice('Copy objects from this board before pasting.', true);
      } else if (value.kind === 'image') {
        appendFiles(await api.attachBoardFiles(caseId, [{ name: 'Pasted image.png', data: value.data }]), point);
      } else {
        pasteText(value.text, point);
      }
    });
  }

  function pasteTransfer(event: ClipboardEvent<HTMLDivElement> | DragEvent<HTMLDivElement>, transfer: DataTransfer, point: XYPosition) {
    if ((event.target as HTMLElement).closest(textInputSelector)) return;
    const files = Array.from(transfer.files);
    const uri = transfer.getData('text/uri-list').split(/\r?\n/).find((line) => line.trim() && !line.startsWith('#'));
    const text = uri ?? transfer.getData('text/plain');
    if (!files.length && !text) return;
    event.preventDefault();
    event.stopPropagation();
    if (files.length) importFiles(async () => api.attachBoardFiles(caseId, await uploads(files)), point);
    else pasteText(text, point);
  }

  async function openLink(node: GraphNode) {
    try { if (await flush()) await api.openBoardLink(caseId, graph.id, node.id); }
    catch (error) { onNotice(errorText(error), true); }
  }

  async function saveFile(node: GraphNode) {
    try { if (node.assetId && await api.saveBoardFile(caseId, node.assetId)) onNotice('Attachment saved.'); }
    catch (error) { onNotice(errorText(error), true); }
  }

  function selectAll() {
    render({ nodes: live.current.nodes.map((node) => ({ ...node, selected: true })), edges: live.current.edges.map((edge) => ({ ...edge, selected: true })) });
  }

  function keyboard(event: KeyboardEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest(textInputSelector)) return;
    const control = event.ctrlKey || event.metaKey;
    if (event.key === 'Escape') { chooseTool('select'); return; }
    const key = event.key.toLowerCase();
    const shortcut = !control && !event.altKey ? tools.find(({ key: hotkey }) => hotkey.toLowerCase() === key) : undefined;
    if (shortcut) { event.preventDefault(); chooseTool(shortcut.id); return; }
    if (!control && !event.altKey && key === 'm') { event.preventDefault(); showMinimap((shown) => !shown); return; }
    if (key === 'f2' && selectedNodes().size === 1) {
      const node = content.current.nodes.find((item) => selectedNodes().has(item.id));
      if (node) { event.preventDefault(); editNode(node); }
      return;
    }
    const actions: Record<string, () => void> = {
      a: selectAll, c: copyToClipboard, v: () => void pasteFromClipboard(),
      d: () => insert(selectedContent(content.current, selectedNodes())),
      z: () => travel(event.shiftKey ? 'redo' : 'undo'), y: () => travel('redo'),
    };
    const action = control ? actions[key] : key === 'delete' || key === 'backspace' ? () => deleteSelection(selectedNodes(), selectedEdges()) : undefined;
    if (action) { event.preventDefault(); event.stopPropagation(); action(); }
  }

  function anchor(event: { clientX: number; clientY: number }): XYPosition {
    const bounds = pane.current?.getBoundingClientRect();
    return { x: event.clientX - (bounds?.left ?? 0), y: event.clientY - (bounds?.top ?? 0) };
  }

  function contextMenu(event: MouseEvent | globalThis.MouseEvent, next: MenuTarget) {
    event.preventDefault();
    setMenu({ ...next, point: anchor(event) });
  }

  async function exportImage(format: ExportFormat) {
    setExporting(true);
    try {
      finishEditing();
      if (!await flush()) return;
      const snapshot = content.current;
      const image = format === 'json' ? undefined : graphSvg(snapshot, theme, await exportImages(caseId, snapshot.nodes), grid);
      const data = format === 'png' && image ? await graphPng(image) : image?.svg;
      if (await api.exportGraph(caseId, graph.id, format, data)) onNotice(`Graph exported as ${format.toUpperCase()}.`);
    } catch (failure) { onNotice(errorText(failure), true); }
    finally { setExporting(false); }
  }

  const selected = view.nodes.filter((node) => node.selected);
  const selectedEdgeCount = view.edges.filter((edge) => edge.selected).length;
  const selectedItem = selected.length === 1 ? selected[0].data : undefined;
  const colorable = selected.filter(({ data }) => isBoardPiece(data) || data.kind === 'ink');
  const canGroup = selected.filter(({ data }) => !data.parentId && !isContainer(data)).length >= 2;
  const canAlign = selected.filter(({ data }) => !isContainer(data)).length >= 2;
  const menuNode = menu?.kind === 'node' ? content.current.nodes.find((node) => node.id === menu.id) : undefined;
  const menuEdge = menu?.kind === 'edge' ? view.edges.find((edge) => edge.id === menu.id)?.data : undefined;
  const shortcuts: Record<Exclude<BoardTool, 'connect'>, string> = {
    text: 'Click the board and start typing.', entity: 'Click the board to place an entity.', frame: 'Click the board to place a frame.', sticky: 'Click the board to place a note.',
    shape: 'Click the board to place a shape.', pen: 'Drag to draw.', pan: 'Drag to move around the board.', select: 'Drag to select · Space + drag to pan',
  };
  const instructions = tool === 'connect' ? source ? 'Choose the destination object.' : 'Choose the source object.' : shortcuts[tool];

  return <div className="graph-editor" onKeyDownCapture={keyboard}>
    <div className="graph-document-bar">
      <div className="graph-document-name"><span className="board-heading-mark"><Workflow size={19} /></span>
        <div className="board-heading-text"><span title={caseTitle}>{caseTitle}</span><h1>{title}</h1></div>
        <button className="icon-button" title={t("Rename graph")} aria-label={t("Rename graph")} onClick={() => setRenaming(true)}><Pencil size={15} /></button></div>
      <div className="graph-document-actions">
        <span className={`graph-save graph-save-${state.status}`} role="status" title={state.status === 'error' ? t(state.message) : undefined}>{state.status === 'saving' ? t("Saving…") : state.status === 'saved' ? t("Saved") : t("Save error")}</span>
        {state.status === 'error' && <button className="secondary small" onClick={() => void flush()}>{t("Retry save")}</button>}
        <button className="secondary small" onClick={() => { finishEditing(); setMenu(null); setDiagramOpen(true); }}><Workflow size={15} />{t('Create diagram')}</button>
        <select className="graph-select" aria-label={t('Grid pattern')} value={grid} onChange={event => {
          const next = event.target.value as BoardGrid;
          setGrid(next); enqueue(title, { ...content.current, viewport: viewport.current, snap, grid: next });
        }}><option value="dots">{t('Dots')}</option><option value="lines">{t('Square grid')}</option><option value="none">{t('No grid')}</option></select>
        <select className="graph-select" aria-label={t("Export graph")} value="" disabled={exporting} onChange={(event) => void exportImage(event.target.value as ExportFormat)}>
          <option value="" disabled>{exporting ? t("Exporting…") : t("Export…")}</option><option value="png">{t("PNG image")}</option><option value="svg">{t("SVG vector")}</option><option value="json">{t("JSON document")}</option>
        </select>
        {boardControls}
        <button className="icon-button board-focus-button" aria-label={focused ? t("Exit board focus") : t("Focus board")} title={focused ? t("Exit board focus") : t("Focus board")} onClick={onFocusMode}>
          {focused ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
        </button>
      </div>
    </div>
    {state.status === 'error' && <p className="graph-save-message" role="alert">{t(state.message)}</p>}
    <div className={`graph-pane tool-${tool}${guides.length ? ' has-alignment' : ''}`} ref={pane} tabIndex={0} aria-label={t("Investigation graph canvas")}
      onPointerDownCapture={event => {
        if (inlineText.current && !(event.target as Element).closest('.board-text-input, .board-text-toolbar, .react-flow__resize-control')) finishEditing();
      }}
      onPointerMoveCapture={(event) => { pointer.current = { x: event.clientX, y: event.clientY }; ignoreAlignment.current = event.altKey; }}
      onPaste={(event) => pasteTransfer(event, event.clipboardData, insertionPoint())}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.some((type) => ['Files', 'text/uri-list', 'text/plain'].includes(type))) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
      }}
      onDrop={(event) => pasteTransfer(event, event.dataTransfer, flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }, { snapToGrid: snap }))}>
      <GraphArrow />
      <BoardElements.Provider value={{ theme, editing, resizeEnabled: tool === 'select' && !editing, editLabel, editText, finishEditing, cancelEditing, registerTextEditor, selectText }}>
      <MediaActions.Provider value={{ caseId, resizeEnabled: tool === 'select' && !editing, openLink: (node) => void openLink(node), saveFile: (node) => void saveFile(node) }}>
      <ReactFlow<CanvasNode, CanvasEdge> nodes={view.nodes} edges={view.edges} nodeTypes={graphNodeTypes} edgeTypes={graphEdgeTypes} className={theme}
        onNodesChange={nodeChanges} onEdgesChange={edgeChanges} defaultViewport={graph.snapshot.viewport} onMoveEnd={(_event, next) => moveViewport(next)}
        onNodeDragStop={() => { setGuides([]); persistPositions(live.current.nodes); }}
        onSelectionDragStop={() => { setGuides([]); persistPositions(live.current.nodes); }}
        connectionMode={ConnectionMode.Loose}
        onConnect={({ source: first, target, sourceHandle, targetHandle }) => addConnection(first, target, connectionSide(sourceHandle, 'right'), connectionSide(targetHandle, 'left'))}
        isValidConnection={({ source: first, target }) => first !== target}
        edgesReconnectable={tool === 'select' && !editing} reconnectRadius={9}
        onReconnectStart={() => setMenu(null)}
        onReconnect={tool === 'select' && !editing ? (edge, connection) => {
          const { source: first, target, sourceHandle, targetHandle } = connection;
          if (!first || !target || first === target || content.current.edges.some(item => item.id !== edge.id && item.source === first && item.target === target)) return;
          apply({ ...content.current, edges: content.current.edges.map(item => item.id === edge.id ? { ...item, source: first, target,
            sourceSide: connectionSide(sourceHandle, 'right'), targetSide: connectionSide(targetHandle, 'left') } : item) }, new Set(), new Set([edge.id]));
        } : undefined}
        connectionLineType={ConnectionLineType.SmoothStep} connectionLineStyle={{ stroke: 'var(--graph-line)', strokeWidth: 1.25 }}
        minZoom={0.15} maxZoom={3} deleteKeyCode={null} panActivationKeyCode="Space" multiSelectionKeyCode={['Control', 'Meta']}
        selectionKeyCode="Shift" selectionMode={SelectionMode.Partial} selectionOnDrag={tool === 'select'} panOnDrag={tool === 'pan' ? true : [1, 2]}
        snapToGrid={snap} snapGrid={[20, 20]}
        nodesDraggable={tool === 'select'} elementsSelectable={tool === 'select'} nodesConnectable={tool === 'select' || tool === 'connect'}
        zoomOnDoubleClick={false} elevateEdgesOnSelect onlyRenderVisibleElements={view.nodes.length > 200} proOptions={{ hideAttribution: true }}
        onPaneClick={placeAt}
        onNodeClick={(event, node) => {
          if (isContainer(node.data) && (tool === 'sticky' || tool === 'shape' || tool === 'text' || tool === 'entity')) { placeAt(event, node); return; }
          if (tool !== 'connect' || !canConnect(node.data)) return;
          if (!source || source === node.id) { setSource(node.id); render({ ...live.current, nodes: live.current.nodes.map((item) => ({ ...item, selected: item.id === node.id })) }); }
          else addConnection(source, node.id);
        }}
        onNodeDoubleClick={(_event, node) => { if (tool === 'select') editNode({ ...node.data, position: node.position }); }}
        onEdgeClick={(event, edge) => { if (tool === 'select') setMenu({ kind: 'edge', id: edge.id, point: anchor(event) }); }}
        onEdgeContextMenu={(event, edge) => contextMenu(event, { kind: 'edge', id: edge.id })}
        onNodeContextMenu={(event, node) => contextMenu(event, { kind: 'node', id: node.id })}
        onPaneContextMenu={(event) => contextMenu(event, { kind: 'pane', position: flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }) })}>
        {grid !== 'none' && <Background variant={grid === 'lines' ? BackgroundVariant.Lines : BackgroundVariant.Dots} gap={grid === 'lines' ? 20 : 24} size={.8} lineWidth={.5} color="var(--graph-grid)" bgColor="var(--graph-bg)" />}
        {guides.length > 0 && <ViewportPortal><svg className="alignment-guides" aria-hidden="true">
          {guides.map(guide => <line key={guide.axis} data-axis={guide.axis}
            x1={guide.axis === 'x' ? guide.at : guide.from} y1={guide.axis === 'y' ? guide.at : guide.from}
            x2={guide.axis === 'x' ? guide.at : guide.to} y2={guide.axis === 'y' ? guide.at : guide.to} />)}
        </svg></ViewportPortal>}
        {minimap && view.nodes.length > 0 && <MiniMap<CanvasNode> className="board-minimap" ariaLabel="Board minimap" pannable zoomable
          style={{ width: 176, height: 108 }}
          bgColor="var(--board-dock)" maskColor="var(--board-map-mask)" maskStrokeColor="var(--board-accent)" maskStrokeWidth={1.5}
          nodeColor={(node) => node.data.tone ? boardColor(node.data.tone, theme).border : 'var(--board-map-node)'} nodeBorderRadius={2} />}
      </ReactFlow>
      </MediaActions.Provider>
      </BoardElements.Provider>
      {tool === 'pen' && <BoardPen color={boardColor(tone, theme).ink} onStroke={drawStroke} />}
      <BoardTools tool={tool} onTool={chooseTool} theme={theme} tone={tone} onTone={setTone} shape={shape} onShape={setShape}
        importing={importing} onFiles={() => importFiles(() => api.chooseBoardFiles(caseId), insertionPoint(false))} onLink={() => setLinkDraft({ point: insertionPoint(false) })}
        undo={history.current.undo.length > 0} redo={history.current.redo.length > 0} onUndo={() => travel('undo')} onRedo={() => travel('redo')} snap={snap} onSnap={toggleSnap} />
      {view.nodes.length === 0 && tool === 'select' && <div className="graph-empty"><span className="board-empty-icon"><StickyNote size={25} strokeWidth={1.45} /></span>
        <h2>{t("No nodes yet")}</h2><p>{t("Place an object or paste an image or a link.")}</p><div className="board-empty-actions">
          <button className="primary small" onClick={() => chooseTool('sticky')}><StickyNote size={15} /> {t(" Place a sticky note")}</button>
          <button className="secondary small" onClick={addAtCenter}><Type size={15} /> {t(" Add text")}</button>
          <button className="secondary small" onClick={() => setDiagramOpen(true)}><Workflow size={15} />{t('Create diagram')}</button></div></div>}
      {tool === 'select' && selectedItem?.kind === 'label' && <TextToolbar key={selectedItem.id} node={selectedItem} onChange={changes => editText(selectedItem.id, changes)}
        colorSelection={colorSelection?.id === selectedItem.id ? colorSelection : null}
        onColorChange={changes => { if (textColorController.current?.id === selectedItem.id) textColorController.current.controller.apply(changes); }}
        onOpenLink={() => { finishEditing(); void openLink(selectedItem); }}
        onDelete={() => { cancelEditing(); deleteSelection(new Set([selectedItem.id])); }} />}
      {tool === 'select' && !editing && selectedItem?.kind !== 'label' && (selected.length > 0 || selectedEdgeCount > 0) && <div className="board-selection board-dock" role="toolbar" aria-label={t("Selection actions")}>
        <span className="board-selection-count">{selected.length + selectedEdgeCount} {t(" selected")}</span>
        {colorable.length > 0 && <ToneChoices theme={theme} value={colorable[0].data.tone ?? 'slate'} onChange={(value) => updateSelection({ tone: value }, new Set(colorable.map((node) => node.id)))} />}
        {selectedItem?.kind === 'shape' && <select className="graph-select" aria-label={t("Selected shape")} value={selectedItem.shape} onChange={(event) => updateSelection({ shape: event.target.value as BoardShape }, new Set([selectedItem.id]))}>
          {boardShapes.map(({ value, name }) => <option key={value} value={value}>{t(name)}</option>)}</select>}
        {selectedItem && (selectedItem.kind === 'link' || (!isMedia(selectedItem) && selectedItem.kind !== 'ink')) && <button className="icon-button" aria-label={t("Edit selection")} title={t("Edit selection (F2)")} onClick={() => editNode(selectedItem)}><Pencil size={15} /></button>}
        {canAlign && <><button className="icon-button" aria-label={t("Align selection left")} title={t("Align left")} onClick={() => alignSelection('x')}><MoveHorizontal size={15} /></button>
          <button className="icon-button" aria-label={t("Align selection top")} title={t("Align top")} onClick={() => alignSelection('y')}><MoveVertical size={15} /></button></>}
        {canGroup && <button className="icon-button" aria-label={t("Group selection")} title={t("Group selection")} onClick={groupSelection}><BoxSelect size={16} /></button>}
        {selected.length > 0 && <button className="icon-button" aria-label={t("Duplicate selection")} title={t("Duplicate selection (Ctrl+D)")} onClick={() => insert(selectedContent(content.current, selectedNodes()))}><Copy size={15} /></button>}
        <button className="icon-button danger-icon" aria-label={t("Delete selection")} title={t("Delete selection")} onClick={() => deleteSelection(selectedNodes(), selectedEdges())}><Trash2 size={15} /></button>
      </div>}
      {outline && <aside className="board-outline board-dock" aria-label={t("Board outline")}><header><strong>{t("Frames &amp; groups")}</strong>
        <button className="icon-button" aria-label={t("Close board outline")} onClick={() => showOutline(false)}><X size={16} /></button></header>
        {view.nodes.some(({ data }) => isContainer(data)) ? view.nodes.filter(({ data }) => isContainer(data)).map((node) => <button key={node.id} onClick={() => {
          const { width, height } = nodeSize(node.data);
          void flow.setCenter(node.position.x + width / 2, node.position.y + height / 2, { zoom: Math.min(zoom, 1.1) });
          showOutline(false);
        }}><Frame size={14} /><span>{t(node.data.label)}</span></button>) : <p>{t("Frame and group names will appear here.")}</p>}
      </aside>}
      <div className="graph-hint">{t(instructions)}</div>
      <div className="graph-camera" role="toolbar" aria-label={t("Graph zoom")}>
        <button className="icon-button" aria-label={t("Board outline")} title={t("Board outline")} aria-pressed={outline} onClick={() => showOutline(!outline)}><Layers3 size={16} /></button>
        <button className="icon-button" aria-label={t("Show minimap")} title={t("Show minimap (M)")} aria-pressed={minimap} onClick={() => showMinimap(!minimap)}><MapIcon size={16} /></button>
        <span className="board-dock-divider" />
        <button className="icon-button" aria-label={t("Zoom out")} title={t("Zoom out")} onClick={() => void flow.zoomOut()}><Minus size={16} /></button>
        <button className="graph-zoom-value" aria-label={t("Reset zoom")} title={t("Reset zoom")} onClick={() => void flow.zoomTo(1)}>{Math.round(zoom * 100)}%</button>
        <button className="icon-button" aria-label={t("Zoom in")} title={t("Zoom in")} onClick={() => void flow.zoomIn()}><Plus size={16} /></button>
        <button className="icon-button" aria-label={t("Fit to content")} title={t("Fit to content")} onClick={() => void flow.fitView({ padding: boardFitPadding, maxZoom: 1.35 })}><Focus size={16} /></button>
      </div>
      {menu && <div ref={contextMenuRef} className={`graph-popover${menuEdge ? ' graph-edge-menu' : ''}`} style={{
        left: Math.max(8, Math.min(menu.point.x + 11, (pane.current?.clientWidth ?? 320) - (menuEdge ? 258 : 194))),
        top: Math.max(8, Math.min(menu.point.y + 10, (pane.current?.clientHeight ?? 350) - (menuEdge ? 510 : menu.kind === 'pane' ? 275 : 245))),
      }}>
        {menuEdge && <ConnectionMenu edge={menuEdge} onClose={() => setMenu(null)} onDelete={() => deleteSelection(new Set(), new Set([menuEdge.id]))} onApplyToAll={() => {
          const appearance = connectionAppearance(menuEdge);
          apply({ ...content.current, edges: content.current.edges.map(edge => ({ ...edge, ...appearance })) });
          rememberConnectionStyle(menuEdge);
        }} onChange={(changes) => {
          apply({ ...content.current, edges: content.current.edges.map((edge) => edge.id === menuEdge.id ? { ...edge, ...changes } : edge) });
          if (['style', 'direction', 'dashed', 'strokeWidth'].some(key => key in changes)) rememberConnectionStyle({ ...menuEdge, ...changes });
        }} />}
        {menuNode && <>
          {(menuNode.kind === 'link' || (!isMedia(menuNode) && menuNode.kind !== 'ink')) && <button onClick={() => editNode(menuNode)}><Pencil size={15} /> {t(" Edit")}</button>}
          {menuNode.kind === 'label' && <button onClick={() => showProperties(menuNode)}><ContactRound size={15} /> {t(" Properties")}</button>}
          {canConnect(menuNode) && <button onClick={() => { chooseTool('connect'); setSource(menuNode.id); }}><Link2 size={15} /> {t(" Connect from here")}</button>}
          {canConnect(menuNode) && <button onClick={() => { setMenu(null); setRecordLinks(menuNode); }}><Paperclip size={15} /> {t(" Link case records")}</button>}
          {canAlign && <><button onClick={() => alignSelection('x')}><MoveHorizontal size={15} /> {t(" Align left")}</button><button onClick={() => alignSelection('y')}><MoveVertical size={15} /> {t(" Align top")}</button></>}
          <button onClick={() => insert(selectedContent(content.current, new Set([menuNode.id])))}><BoxSelect size={15} /> {t(" Duplicate")}</button>
          <button onClick={() => deleteSelection(new Set([menuNode.id]))}><Trash2 size={15} /> {t(" Delete")}</button>
        </>}
        {menu.kind === 'pane' && <>
          <button onClick={() => placeText(menu.position)}><Type size={15} /> {t(" Add text")}</button>
          <button onClick={() => addNode(menu.position, 'entity')}><ContactRound size={15} /> {t(" Add entity")}</button>
          <button onClick={() => placePiece('sticky', menu.position, 'sand')}><StickyNote size={15} /> {t(" Add sticky note")}</button>
          <button onClick={() => addNode(menu.position, 'frame')}><Frame size={15} /> {t(" Add frame")}</button>
          <button onClick={() => { setMenu(null); void pasteFromClipboard(menu.position); }}><Copy size={15} /> {t(" Paste")}</button>
          <button onClick={() => { setMenu(null); importFiles(() => api.chooseBoardFiles(caseId), menu.position); }}><Paperclip size={15} /> {t(" Attach files")}</button>
          <button onClick={() => { setMenu(null); setLinkDraft({ point: menu.position }); }}><Globe2 size={15} /> {t(" Add web link")}</button>
          <button onClick={() => { setMenu(null); void flow.fitView({ padding: boardFitPadding, maxZoom: 1.35 }); }}><Crosshair size={15} /> {t(" Fit view")}</button>
        </>}
      </div>}
    </div>
    {diagramOpen && <ProcessDiagramDialog theme={theme} connectionStyle={newConnectionStyle.current} onClose={() => setDiagramOpen(false)} onCreate={addDiagram} />}
    {draft && <NodeDialog node={draft.node} editing={draft.editing} onClose={() => setDraft(null)} onSubmit={(node) => {
      const previous = content.current;
      const former = previous.nodes.find(item => item.id === node.id);
      if (node.kind === 'label' && former?.textRanges && former.label !== node.label) node = { ...node, textRanges: rebaseTextRanges(former.label, node.label, former.textRanges) };
      apply({ ...previous, nodes: draft.editing ? previous.nodes.map((item) => item.id === node.id ? node : item) : [...previous.nodes, node] }, new Set([node.id]), new Set());
      setDraft(null); setTool('select');
    }} />}
    {renaming && <GraphNameDialog title={title} onClose={() => setRenaming(false)} onSubmit={(name) => {
      if (name !== title) { setTitle(name); enqueue(name, { ...content.current, viewport: viewport.current, snap, grid }); }
      setRenaming(false);
    }} />}
    {linkDraft && <BoardLinkDialog initial={linkDraft.node?.url ? { label: linkDraft.node.label, url: linkDraft.node.url } : undefined} onClose={() => setLinkDraft(null)}
      onSubmit={(url, label) => { addLink(url, linkDraft.point, label, linkDraft.node); setLinkDraft(null); }} />}
    {recordLinks && <Dialog title={t("Link case records")} onClose={() => setRecordLinks(null)}>
      <form className="dialog-form form-stack" onSubmit={(event) => {
        event.preventDefault();
        const previous = content.current;
        apply({ ...previous, nodes: previous.nodes.map((node) => node.id === recordLinks.id
          ? { ...node, entityId: recordLinks.entityId, sourceIds: recordLinks.sourceIds }
          : node) });
        setRecordLinks(null);
      }}>
        <label>{t("Linked entity")}<select aria-label={t("Linked entity")} value={recordLinks.entityId ?? ''} onChange={(event) => setRecordLinks({ ...recordLinks, entityId: event.target.value || undefined })}>
          <option value="">{t("None")}</option>
          {records.filter((item) => item.kind === 'entity').map((item) => <option value={item.id} key={item.id}>{item.title}</option>)}
        </select></label>
        <label>{t("Linked sources")}<select aria-label={t("Linked sources")} multiple value={recordLinks.sourceIds?.filter((id) => records.some((item) => item.id === id)) ?? []}
          onChange={(event) => setRecordLinks({ ...recordLinks, sourceIds: Array.from(event.target.selectedOptions, (option) => option.value) })}>
          {records.filter((item) => item.kind === 'source').map((item) => <option value={item.id} key={item.id}>{item.title}</option>)}
        </select></label>
        {records.filter((item) => recordLinks.entityId === item.id || recordLinks.sourceIds?.includes(item.id)).map((item) =>
          <button type="button" className="secondary small" key={item.id} onClick={() => { setRecordLinks(null); onOpenRecord(item); }}>{t("Open ")}{item.title}</button>)}
        <button className="primary" type="submit">{t("Save links")}</button>
      </form>
    </Dialog>}
  </div>;
}
