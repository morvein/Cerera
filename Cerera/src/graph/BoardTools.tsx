// Localized interface
import { t, useLanguage } from "../i18n";
import { BoxSelect, Circle, ContactRound, Diamond, Globe2, Hand, Link2, MousePointer2, Paperclip, PencilLine, Redo2, Scan, Square, StickyNote, Type, Undo2 } from 'lucide-react';
import type { Theme } from '../api';
import { boardColor, boardShapes, boardTones } from './boardStyle';
import type { BoardShape, BoardTone } from './model';

export const tools = [
  { id: 'select', title: 'Select', key: 'V', icon: MousePointer2 }, { id: 'pan', title: 'Pan', key: 'H', icon: Hand },
  { id: 'sticky', title: 'Place sticky note', key: 'N', icon: StickyNote }, { id: 'shape', title: 'Place shape', key: 'S', icon: Square },
  { id: 'text', title: 'Place text', key: 'T', icon: Type }, { id: 'entity', title: 'Place entity', key: 'D', icon: ContactRound },
  { id: 'connect', title: 'Connect nodes', key: 'L', icon: Link2 },
  { id: 'pen', title: 'Draw with pen', key: 'P', icon: PencilLine }, { id: 'frame', title: 'Place frame', key: 'F', icon: Scan },
] as const;

export type BoardTool = typeof tools[number]['id'];
type ChoiceProps = { value: BoardTone; theme: Theme; onChange: (tone: BoardTone) => void };
const shapeIcon = { rectangle: Square, ellipse: Circle, diamond: Diamond };

export function ToneChoices({ value, theme, onChange }: ChoiceProps) {
  useLanguage();
  return <div className="board-swatches" role="group" aria-label={t("Board colors")}>
    {boardTones.map((tone) => <button key={tone.value} type="button" aria-label={t("{0} color", t(tone.name))} title={t(tone.name)}
      aria-pressed={tone.value === value} onClick={() => onChange(tone.value)}>
      <span style={{ background: boardColor(tone.value, theme).fill, borderColor: boardColor(tone.value, theme).border }} />
    </button>)}
  </div>;
}

export function BoardTools({ tool, onTool, theme, tone, onTone, shape, onShape, undo, redo, onUndo, onRedo, snap, onSnap, importing, onFiles, onLink }: {
  tool: BoardTool; onTool: (tool: BoardTool) => void; theme: Theme; tone: BoardTone; onTone: (tone: BoardTone) => void;
  shape: BoardShape; onShape: (shape: BoardShape) => void; undo: boolean; redo: boolean; onUndo: () => void; onRedo: () => void;
  snap: boolean; onSnap: () => void;
  importing: boolean; onFiles: () => void; onLink: () => void;
}) {
  useLanguage();
  const palette = { sticky: 'Sticky note', shape: 'Shape', pen: 'Pen color' };
  return <>
    <div className="graph-toolbar board-dock" role="toolbar" aria-label={t("Graph tools")}>
      <div className="board-toolbar-group">
        {tools.slice(0, 2).map(({ id, title, key, icon: Icon }) => <button key={id} className="icon-button" aria-label={t(title)} title={`${t(title)} (${key})`} aria-pressed={tool === id} onClick={() => onTool(id)}><Icon size={17} /></button>)}
      </div>
      <div className="board-toolbar-group">
        {tools.slice(2).map(({ id, title, key, icon: Icon }) => <button key={id} className="icon-button" aria-label={t(title)} title={`${t(title)} (${key})`} aria-pressed={tool === id} onClick={() => onTool(id)}><Icon size={17} /></button>)}
      </div>
      <div className="board-toolbar-group">
        <button className="icon-button" aria-label={t("Attach files")} title={t("Attach files")} disabled={importing} onClick={onFiles}><Paperclip size={17} /></button>
        <button className="icon-button" aria-label={t("Add web link")} title={t("Add web link")} onClick={onLink}><Globe2 size={17} /></button>
      </div>
      <div className="board-toolbar-group">
        <button className="icon-button" aria-label={t("Snap to grid")} title={t("Snap to grid")} aria-pressed={snap} onClick={onSnap}><BoxSelect size={16} /></button>
        <button className="icon-button" aria-label={t("Undo")} title={t("Undo (Ctrl+Z)")} disabled={!undo} onClick={onUndo}><Undo2 size={16} /></button>
        <button className="icon-button" aria-label={t("Redo")} title={t("Redo (Ctrl+Y)")} disabled={!redo} onClick={onRedo}><Redo2 size={16} /></button>
      </div>
    </div>
    {(tool === 'sticky' || tool === 'shape' || tool === 'pen') && <div className="board-palette board-dock" aria-label={t("{0} options", palette[tool])}>
      <strong>{t(palette[tool])}</strong>
      {tool === 'shape' && <div className="board-shapes" role="group" aria-label={t("Shapes")}>{boardShapes.map(({ value, name }) => {
        const Icon = shapeIcon[value];
        return <button type="button" key={value} aria-pressed={shape === value} onClick={() => onShape(value)}><Icon size={16} />{t(name)}</button>;
      })}</div>}
      <ToneChoices theme={theme} value={tone} onChange={onTone} />
    </div>}
  </>;
}
