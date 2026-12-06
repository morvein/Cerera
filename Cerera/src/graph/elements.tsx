// Localized interface
import { t, useLanguage } from "../i18n";
import { createContext, lazy, memo, Suspense, useContext, useLayoutEffect, useRef, type CSSProperties } from 'react';
import { BaseEdge, NodeResizer, NodeResizeControl, useReactFlow, type EdgeProps, type NodeProps } from '@xyflow/react';
import { AtSign, Building2, CalendarDays, CircleDollarSign, FileText, Globe2, Hash, MapPin, Network, Phone, SquarePen, UserRound } from 'lucide-react';
import { arrow, connectionPath, lineMarkers } from './geometry';
import { ConnectionHandles } from './ConnectionHandles';
import type { Theme } from '../api';
import { boardColor } from './boardStyle';
import { MediaNode } from './MediaNode';
import { defaultConnectionWidth, nodeName, nodeSize, type CanvasEdge, type CanvasNode, type GraphNode } from './model';
import { textCss, textStyle } from './textStyle';
import { textRuns } from '../../desktop/board-text-ranges.mjs';
import type { ColorSelection, TextColorController } from './CanvasTextEditor';

const CanvasTextEditor = lazy(() => import('./CanvasTextEditor').then(module => ({ default: module.CanvasTextEditor })));

export const BoardElements = createContext<{
  theme: Theme; editing: string | null; resizeEnabled: boolean; editLabel: (id: string, label: string) => void; finishEditing: () => void;
  cancelEditing: () => void;
  editText: (id: string, changes: Partial<GraphNode>) => void;
  registerTextEditor: (id: string, controller: TextColorController) => () => void;
  selectText: (id: string, selection: ColorSelection | null) => void;
}>({ theme: 'light', editing: null, resizeEnabled: false, editLabel: () => {}, finishEditing: () => {}, cancelEditing: () => {}, editText: () => {}, registerTextEditor: () => () => {}, selectText: () => {} });

const entityIcons: Record<string, typeof UserRound> = {
  Person: UserRound, Organization: Building2, Username: AtSign, Email: AtSign, 'Phone Number': Phone,
  Domain: Globe2, 'IP Address': Network, 'Social Account': AtSign, 'Crypto Wallet': CircleDollarSign,
  Transaction: CircleDollarSign, Location: MapPin, Document: FileText, Event: CalendarDays, Note: SquarePen,
};

const TextLabel = memo(function TextLabel({ id, data, selected, isConnectable }: Pick<NodeProps<CanvasNode>, 'id' | 'data' | 'selected' | 'isConnectable'>) {
  useLanguage();
  const { editing, resizeEnabled, editText, finishEditing, cancelEditing, registerTextEditor, selectText } = useContext(BoardElements);
  const typing = editing === id && !data.locked;
  const style = textStyle(data);
  const text = useRef<HTMLDivElement | null>(null);
  const display = useRef<HTMLDivElement | null>(null);
  const editableWidth = typing ? data.width : undefined;
  useLayoutEffect(() => {
    if (!typing && !selected) return;
    const element = typing ? text.current?.querySelector<HTMLElement>('[contenteditable=true]') : display.current;
    if (element && element.scrollHeight + 4 > nodeSize(data).height + 1) editText(id, { height: Math.min(40000, element.scrollHeight + 4) });
  }, [typing, selected, data.label, data.textStyle, data.textRanges, editableWidth]);
  return <div className={`graph-node-label board-free-text${selected ? ' is-selected' : ''}${typing ? ' is-typing' : ''}`} style={textCss(data)}>
    <NodeResizer nodeId={id} isVisible={selected && !data.locked && (resizeEnabled || typing)} minWidth={48} minHeight={24} maxWidth={40000} maxHeight={40000}
      handleStyle={{ background: '#fff', borderColor: '#92949b' }} handleClassName="board-text-resize" lineClassName="board-text-boundary" />
    <ConnectionHandles label={data.label} connectable={isConnectable && !typing} />
    {typing ? <div ref={text} className="board-text-editing"><Suspense fallback={<span role="status">{t("Opening text…")}</span>}>
      <CanvasTextEditor id={id} label={t(data.label)} ranges={data.textRanges} style={style}
        onChange={(label, textRanges, height) => editText(id, { label, textRanges, height: Math.min(40000, Math.max(nodeSize(data).height, height)) })}
        onSelection={selection => selectText(id, selection)} register={controller => registerTextEditor(id, controller)} onFinish={finishEditing} onCancel={cancelEditing}/>
    </Suspense></div> : <div ref={display} className="board-text-content">{textRuns(data.label, data.textRanges).map(run => {
      const color = run.color ?? style.color, highlight = run.highlight ?? style.highlight;
      return <span key={run.from} style={{ color: color === 'auto' ? 'var(--text)' : color, backgroundColor: highlight === 'none' ? undefined : highlight }}>{run.text}</span>;
    })}</div>}
  </div>;
});

const Evidence = memo(function Evidence({ id, data, selected, isConnectable }: NodeProps<CanvasNode>) {
  useLanguage();
  if (data.kind === 'label') return <TextLabel id={id} data={data} selected={selected} isConnectable={isConnectable}/>;
  const Icon = entityIcons[data.entityType] ?? Hash;
  return <div className={`graph-node graph-node-${data.kind}${selected ? ' is-selected' : ''}`} title={data.description || data.label}>
    <ConnectionHandles label={data.label} connectable={isConnectable} />
    {data.kind === 'entity' && <Icon size={15} strokeWidth={1.65} />}
    <div className="graph-node-text"><strong>{t(data.label)}</strong>{data.kind === 'entity' && <small>{t(data.entityType || 'Entity')}</small>}</div>
  </div>;
});

const Container = memo(function Container({ data, selected, id }: NodeProps<CanvasNode>) {
  useLanguage();
  const { resizeEnabled } = useContext(BoardElements);
  return <div className={`graph-container graph-container-${data.kind}${selected ? ' is-selected' : ''}`}>
    <div className="graph-container-title" title={t(data.label)}>{t(data.label)}</div>
    {selected && resizeEnabled && <NodeResizeControl nodeId={id} position="bottom-right" minWidth={100} minHeight={70} maxWidth={40000} maxHeight={40000} className="board-resize" />}
  </div>;
});

const BoardPiece = memo(function BoardPiece({ data, id, selected, isConnectable }: NodeProps<CanvasNode>) {
  useLanguage();
  const { theme, editing, resizeEnabled, editLabel, finishEditing } = useContext(BoardElements);
  const colors = boardColor(data.tone, theme);
  const name = nodeName(data);
  const style = { '--piece-fill': colors.fill, '--piece-border': colors.border, '--piece-ink': colors.ink } as CSSProperties;
  return <div className={`board-piece board-piece-${data.kind} board-shape-${data.shape ?? 'rectangle'}${selected ? ' is-selected' : ''}`} style={style}>
    <ConnectionHandles label={name} connectable={isConnectable && editing !== id} />
    {data.shape === 'diamond' && <svg className="board-diamond" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="M50 1 99 50 50 99 1 50Z" vectorEffect="non-scaling-stroke" /></svg>}
    {editing === id ? <textarea className="board-piece-input nodrag nopan nowheel" autoFocus value={data.label}
      aria-label={data.kind === 'sticky' ? t("Sticky note text") : t("Shape text")} maxLength={data.kind === 'sticky' ? 620 : 100}
      placeholder={data.kind === 'sticky' ? t("Write a note…") : t("Label…")} onBlur={finishEditing}
      onChange={(event) => editLabel(id, event.target.value)} onKeyDown={(event) => {
        if (event.key === 'Escape' || (event.key === 'Enter' && (event.ctrlKey || event.metaKey))) event.currentTarget.blur();
      }} /> : <span className="board-piece-text">{t(data.label)}</span>}
    {selected && resizeEnabled && editing !== id && <NodeResizeControl nodeId={id} position="bottom-right" minWidth={48} minHeight={42} maxWidth={40000} maxHeight={40000} className="board-resize" />}
  </div>;
});

const Ink = memo(function Ink({ data, selected }: NodeProps<CanvasNode>) {
  useLanguage();
  const { theme } = useContext(BoardElements);
  const { width, height } = nodeSize(data);
  const points = data.points?.map(({ x, y }) => `${x},${y}`).join(' ');
  return <svg className={`board-ink${selected ? ' is-selected' : ''}`} width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
    <polyline points={points} fill="none" stroke={boardColor(data.tone, theme).ink} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
});

export const graphNodeTypes = { evidence: Evidence, container: Container, boardPiece: BoardPiece, ink: Ink, media: MediaNode };

export function GraphArrow() {
  useLanguage();
  return <svg className="graph-definitions" width="0" height="0" aria-hidden="true">
    <defs><marker id="cerera-graph-arrow" viewBox={`0 0 ${arrow.width} ${arrow.height}`} markerWidth={arrow.width / defaultConnectionWidth} markerHeight={arrow.height / defaultConnectionWidth} refX={arrow.tip} refY={arrow.middle} orient="auto-start-reverse" markerUnits="strokeWidth">
      <path d={arrow.shape} className="graph-arrow-tip" />
    </marker></defs>
  </svg>;
}

const Connection = memo(function Connection({ data, source, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, selected }: EdgeProps<CanvasEdge>) {
  useLanguage();
  const flow = useReactFlow<CanvasNode, CanvasEdge>();
  if (!data) return null;
  const sourceNode = flow.getNode(source);
  const sourceLeft = sourceNode ? sourceX - (sourceNode.width ?? nodeSize(sourceNode.data).width) : undefined;
  const [path, labelX, labelY] = connectionPath(data.style, { x: sourceX, y: sourceY }, { x: targetX, y: targetY }, sourceLeft, sourcePosition, targetPosition);
  return <BaseEdge path={path} className={`graph-edge-path${selected ? ' is-selected' : ''}`} interactionWidth={Math.max(20, (data.strokeWidth ?? defaultConnectionWidth) + 10)}
    style={{ strokeWidth: data.strokeWidth ?? defaultConnectionWidth }}
    {...lineMarkers(data.direction, 'cerera-graph-arrow')} strokeDasharray={data.dashed ? '5 4' : undefined}
    label={data.label || undefined} labelX={labelX} labelY={labelY} labelShowBg labelBgPadding={[6, 3]} labelBgBorderRadius={4}
    labelStyle={{ fill: 'var(--text)', fontSize: 11 }} labelBgStyle={{ fill: 'var(--graph-bg)', stroke: 'var(--line)' }} />;
});

export const graphEdgeTypes = { connection: Connection };
