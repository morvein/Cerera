// Localized interface
import { t, useLanguage } from "../i18n";
import { useState } from 'react';
import { AlignCenter, AlignLeft, AlignRight, ArrowUpRight, Bold, Highlighter, Italic, Link2, List, ListOrdered, LockKeyhole, Trash2, Type, Underline, UnlockKeyhole, X } from 'lucide-react';
import type { BoardTextStyle, GraphNode } from './model';
import { parseBoardLink } from './media';
import { textFonts, textStyle, textListChange } from './textStyle';
import type { ColorSelection } from './CanvasTextEditor';

const textColors = ['#292927', '#ffffff', '#74746e', '#b02040', '#d94a38', '#ee842b', '#fff2a8', '#ffe082', '#70c59b', '#247b62', '#5286ff', '#334fa0', '#af79ca', '#e1b7de'];

function ColorMenu({ label, value, disabled, onChange }: { label: 'Text color' | 'Text highlight'; value: string; disabled?: boolean; onChange: (color: string) => void }) {
  useLanguage();
  const highlight = label === 'Text highlight';
  const empty = highlight ? 'none' : 'auto';
  const color = value === empty ? highlight ? '#fff2a8' : '#292927' : value;
  return <details className="board-text-colors"><summary aria-label={t(label)} title={t(label)}>
    {highlight ? <Highlighter size={17}/> : <span aria-hidden="true">{t("A")}</span>}
    <i style={{ background: value === empty ? highlight ? 'transparent' : 'var(--text)' : value }}/>
  </summary><div className="board-text-color-panel">
    <strong>{t(label)}</strong><div className="board-text-color-grid" role="group" aria-label={t("{0} palette", t(label))}>
      {textColors.map(color => <button type="button" key={color} aria-label={`${label} ${color}`} title={color} aria-pressed={value === color} disabled={disabled} style={{ backgroundColor: color }}
        onClick={event => { onChange(color); event.currentTarget.closest('details')?.removeAttribute('open'); }}/>)}</div>
    <label>{t("Custom color")}<input aria-label={t("Custom {0}", label.toLowerCase())} type="color" value={color} disabled={disabled} onChange={event => onChange(event.target.value)}/></label>
    <button type="button" className="secondary small" disabled={disabled} onClick={event => { onChange(empty); event.currentTarget.closest('details')?.removeAttribute('open'); }}>{highlight ? t("No highlight") : t("Automatic color")}</button>
  </div></details>;
}

export function TextToolbar({ node, onChange, onDelete, onOpenLink, colorSelection, onColorChange }: {
  node: GraphNode; onChange: (changes: Partial<GraphNode>) => void; onDelete: () => void; onOpenLink: () => void;
  colorSelection: ColorSelection | null; onColorChange: (changes: Partial<ColorSelection>) => void;
}) {
  useLanguage();
  const style = textStyle(node);
  const [link, setLink] = useState(node.url ?? '');
  const [error, setError] = useState('');
  const format = (changes: Partial<BoardTextStyle>) => {
    if (Object.entries(changes).some(([key, value]) => style[key as keyof BoardTextStyle] !== value)) onChange({ textStyle: { ...style, ...changes } });
  };
  return <div className="board-text-toolbar board-dock nodrag nopan nowheel" role="toolbar" aria-label={t("Text formatting")}
    onPointerDown={event => event.stopPropagation()} onMouseDown={event => { if ((event.target as Element).closest('button')) event.preventDefault(); }}>
    <Type size={17} className="board-text-toolbar-mark" aria-hidden="true" />
    <select aria-label={t("Text font")} value={style.fontFamily} disabled={node.locked} onChange={event => format({ fontFamily: event.target.value })}>
      {textFonts.map(font => <option key={font} style={{ fontFamily: font }} value={font}>{font}</option>)}
    </select>
    <input key={`${node.id}:${style.fontSize}`} aria-label={t("Text font size")} type="number" min="8" max="144" step="1" defaultValue={style.fontSize} disabled={node.locked}
      onBlur={event => { const size = Number(event.target.value); if (Number.isFinite(size) && size >= 8 && size <= 144) format({ fontSize: size }); else event.target.value = String(style.fontSize); }}
      onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
    <span className="board-dock-divider" />
    {([[Bold, 'bold', 'Bold text'], [Italic, 'italic', 'Italic text'], [Underline, 'underline', 'Underline text']] as const).map(([Icon, key, label]) =>
      <button key={key} type="button" className="icon-button" aria-label={t(label)} title={t(label)} aria-pressed={style[key]} disabled={node.locked} onClick={() => format({ [key]: !style[key] })}><Icon size={17} /></button>)}
    <select aria-label={t("Text alignment")} title={t("Text alignment")} value={style.align} disabled={node.locked} onChange={event => format({ align: event.target.value as BoardTextStyle['align'] })}>
      <option value="left">{t("Left")}</option><option value="center">{t("Center")}</option><option value="right">{t("Right")}</option>
    </select>
    <span className="board-text-alignment-icon" aria-hidden="true">{style.align === 'left' ? <AlignLeft size={16}/> : style.align === 'center' ? <AlignCenter size={16}/> : <AlignRight size={16}/>}</span>
    <button type="button" className="icon-button" aria-label={t("Bulleted text list")} title={t("Bulleted list")} disabled={node.locked} onClick={() => onChange(textListChange(node, 'bullet'))}><List size={17}/></button>
    <button type="button" className="icon-button" aria-label={t("Numbered text list")} title={t("Numbered list")} disabled={node.locked} onClick={() => onChange(textListChange(node, 'number'))}><ListOrdered size={17}/></button>
    <select aria-label={t("Text line spacing")} title={t("Line spacing")} value={style.lineHeight} disabled={node.locked} onChange={event => format({ lineHeight: Number(event.target.value) })}>
      {[1, 1.2, 1.4, 1.5, 2, 2.5, 3].map(height => <option key={height} value={height}>{height}×</option>)}
    </select>
    <span className="board-dock-divider" />
    <ColorMenu label={t("Text color")} value={colorSelection?.color ?? style.color} disabled={node.locked || !colorSelection} onChange={color => onColorChange({ color })}/>
    <ColorMenu label={t("Text highlight")} value={colorSelection?.highlight ?? style.highlight} disabled={node.locked || !colorSelection} onChange={highlight => onColorChange({ highlight })}/>
    {(node.textRanges?.length || style.color !== 'auto' || style.highlight !== 'none') && <button type="button" className="icon-button" aria-label={t("Reset text colors")} title={t("Reset selected text colors")} disabled={node.locked || !colorSelection} onClick={() => onColorChange({ color: 'auto', highlight: 'none' })}><X size={14}/></button>}
    <details className="board-text-link"><summary aria-label={t("Text link")} title={t("Text link")}><Link2 size={17}/></summary><form onSubmit={event => {
      event.preventDefault();
      const url = link.trim() ? parseBoardLink(link) : null;
      if (link.trim() && !url) { setError('Use an HTTP or HTTPS link.'); return; }
      onChange({ url: url?.href }); setError(''); event.currentTarget.closest('details')?.removeAttribute('open');
    }}>
      <label>{t("Link address")}<input aria-label={t("Text link address")} value={link} maxLength={2048} disabled={node.locked} onChange={event => setLink(event.target.value)} placeholder={t("https://…")}/></label>
      {error && <span role="alert">{t(error)}</span>}
      <div><button type="submit" className="secondary small" disabled={node.locked}>{t("Apply link")}</button>
        {node.url && <button type="button" className="secondary small" onClick={onOpenLink}><ArrowUpRight size={14}/>{t("Open link")}</button>}</div>
    </form></details>
    <span className="board-dock-divider" />
    <button type="button" className="icon-button" aria-label={node.locked ? t("Unlock text") : t("Lock text")} title={node.locked ? t("Unlock text") : t("Lock text")} aria-pressed={Boolean(node.locked)} onClick={() => onChange({ locked: !node.locked })}>{node.locked ? <LockKeyhole size={17}/> : <UnlockKeyhole size={17}/>}</button>
    <button type="button" className="icon-button danger-icon" aria-label={t("Delete text")} title={t("Delete text")} onClick={onDelete}><Trash2 size={17}/></button>
  </div>;
}
