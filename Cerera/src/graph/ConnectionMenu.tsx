// Localized interface
import { t, useLanguage } from "../i18n";
import { ArrowRight, CornerUpRight, Minus, Route, Trash2, X } from 'lucide-react';
import { connectionWidths, defaultConnectionWidth, type GraphEdge } from './model';

const styles = [
  { id: 'orthogonal', name: 'Rounded', icon: CornerUpRight },
  { id: 'straight', name: 'Straight', icon: Minus },
  { id: 'curved', name: 'Curved', icon: Route },
] as const;

export function ConnectionMenu({ edge, onChange, onDelete, onClose, onApplyToAll }: {
  edge: GraphEdge; onChange: (changes: Partial<GraphEdge>) => void; onDelete: () => void; onClose: () => void;
  onApplyToAll: () => void;
}) {
  useLanguage();
  const width = edge.strokeWidth ?? defaultConnectionWidth;
  const widths = connectionWidths.includes(width) ? connectionWidths : [...connectionWidths, width].sort((a, b) => a - b);
  return <>
    <div className="graph-popover-heading"><ArrowRight size={15} /><strong>{t("Connection style")}</strong><button type="button" className="icon-button" aria-label={t("Close connection editor")} onClick={onClose}><X size={15} /></button></div>
    <div className="graph-edge-styles" role="group" aria-label={t("Connection style")}>
      {styles.map(({ id, name, icon: Icon }) => <button key={id} type="button" aria-pressed={edge.style === id} onClick={() => onChange({ style: id })}><Icon size={15} />{t(name)}</button>)}
    </div>
    <label>{t("Line start")}<select aria-label={t("Line start side")} value={edge.sourceSide ?? 'right'} onChange={event => onChange({ sourceSide: event.target.value as GraphEdge['sourceSide'] })}>
      <option value="left">{t("Left side")}</option><option value="right">{t("Right side")}</option>
      <option value="top">{t("Top side")}</option><option value="bottom">{t("Bottom side")}</option>
    </select></label>
    <label>{t("Line end")}<select aria-label={t("Line end side")} value={edge.targetSide ?? 'left'} onChange={event => onChange({ targetSide: event.target.value as GraphEdge['targetSide'] })}>
      <option value="left">{t("Left side")}</option><option value="right">{t("Right side")}</option>
      <option value="top">{t("Top side")}</option><option value="bottom">{t("Bottom side")}</option>
    </select></label>
    <label>{t("Line width, px")}<select aria-label={t("Connection line width")} value={width} onChange={event => onChange({ strokeWidth: Number(event.target.value) })}>
      {widths.map(value => <option key={value} value={value}>{value}</option>)}
    </select></label>
    <label>{t("Arrowhead")}<select aria-label={t("Arrow direction")} value={edge.direction} onChange={(event) => onChange({ direction: event.target.value as GraphEdge['direction'] })}>
      <option value="forward">{t("Forward →")}</option><option value="reverse">{t("Reverse ←")}</option><option value="both">{t("Both ↔")}</option><option value="none">{t("No arrow")}</option>
    </select></label>
    <label>{t("Label")}<input aria-label={t("Connection label")} placeholder={t("Add a label")} maxLength={80} value={edge.label} onChange={(event) => onChange({ label: event.target.value })}
      onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} /></label>
    <div className="graph-popover-footer">
      <label className="check-label"><input type="checkbox" checked={edge.dashed} onChange={(event) => onChange({ dashed: event.target.checked })} />{t("Dashed")}</label>
      <button type="button" className="icon-button danger-icon" title={t("Delete connection")} aria-label={t("Delete connection")} onClick={onDelete}><Trash2 size={16} /></button>
    </div>
    <p className="graph-connection-defaults">{t('New connections use the last style you choose.')}</p>
    <button type="button" className="secondary small" onClick={onApplyToAll}>{t('Apply style to all connections')}</button>
  </>;
}
