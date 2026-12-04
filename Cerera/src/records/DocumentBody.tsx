// Localized interface
import { t, useLanguage } from "../i18n";
import { useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Bold, Italic, Link2, Plus, Sparkles, Trash2, Underline } from 'lucide-react';
import type { BoardFile, GraphSummary } from '../graph/model';
import { Dialog } from '../ui';
import { newBlock, type DocBlock, type DocumentLayout, type RecordDraft, type WorkspaceRecord } from './types';

const plainBlocks = [
  { value: 'paragraph', label: 'Paragraph', kind: 'markdown', text: '' }, { value: 'heading', label: 'Heading', kind: 'heading', text: '' },
  { value: 'bullets', label: 'Bulleted list', kind: 'markdown', text: '- ' }, { value: 'numbers', label: 'Numbered list', kind: 'markdown', text: '1. ' },
  { value: 'quote', label: 'Quote', kind: 'markdown', text: '> ' }, { value: 'table', label: 'Table', kind: 'markdown', text: '| Column 1 | Column 2 |\n| --- | --- |\n|  |  |' },
  { value: 'code', label: 'Code block', kind: 'markdown', text: '```\n\n```' }, { value: 'divider', label: 'Divider', kind: 'divider', text: '' },
] as const;

const referenced = [
  { value: 'source', label: 'Source citation' }, { value: 'image', label: 'Image' },
  { value: 'file', label: 'Attachment reference' }, { value: 'graph', label: 'Graph snapshot' },
] as const;
type ReferenceKind = typeof referenced[number]['value'];

const layoutFields = [
  { key: 'theme', label: 'Style', options: [['paper', 'Professional White'], ['editorial', 'Monochrome Editorial'], ['dark', 'Minimal Dark']] },
  { key: 'font', label: 'Typeface', options: [['sans', 'Sans serif'], ['serif', 'Serif']] },
  { key: 'textSize', label: 'Body size', options: [['standard', 'Standard'], ['large', 'Large'], ['compact', 'Compact']] },
  { key: 'headingSize', label: 'Heading size', options: [['standard', 'Standard'], ['large', 'Large'], ['compact', 'Compact']] },
  { key: 'margin', label: 'Page margins', options: [['standard', 'Standard'], ['wide', 'Wide'], ['narrow', 'Narrow']] },
  { key: 'width', label: 'Text width', options: [['standard', 'Standard'], ['wide', 'Wide'], ['narrow', 'Narrow']] },
  { key: 'spacing', label: 'Line spacing', options: [['normal', 'Normal'], ['relaxed', 'Relaxed'], ['tight', 'Tight']] },
] as const;

function cleanText(text: string) {
  let fence = '';
  let blank = 0;
  return text.split('\n').map((line) => {
    const next = /^\s*(```|~~~)/.exec(line)?.[1];
    if (next) { fence = fence === next ? '' : next; return line; }
    if (fence || /^( {4}|\t)/.test(line)) return line;
    return line.trimEnd().replace(/([^\s]) {2,}(?=\S)/g, '$1 ');
  }).filter((line) => { blank = line ? 0 : blank + 1; return blank < 3; }).join('\n').trimEnd();
}

function MarkdownBlock({ block, onText }: { block: DocBlock; onText: (text: string) => void }) {
  useLanguage();
  const textarea = useRef<HTMLTextAreaElement>(null);
  function format(open: string, close = open) {
    const field = textarea.current;
    if (!field) return;
    const from = field.selectionStart, to = field.selectionEnd;
    onText(block.text.slice(0, from) + open + block.text.slice(from, to) + close + block.text.slice(to));
    requestAnimationFrame(() => { field.focus(); field.setSelectionRange(from + open.length, to + open.length); });
  }
  return <>
    <div className="record-format-tools" aria-label={t("Formatting")}>
      <button className="icon-button" type="button" aria-label={t("Bold")} title={t("Bold")} onClick={() => format('**')}><Bold size={14} /></button>
      <button className="icon-button" type="button" aria-label={t("Italic")} title={t("Italic")} onClick={() => format('_')}><Italic size={14} /></button>
      <button className="icon-button" type="button" aria-label={t("Underline")} title={t("Underline")} onClick={() => format('++')}><Underline size={14} /></button>
      <button className="icon-button" type="button" aria-label={t("Insert web link")} title={t("Insert web link")} onClick={() => format('[', '](https://example.org)')}><Link2 size={14} /></button>
    </div>
    <textarea ref={textarea} aria-label={t("Block text")} rows={Math.min(13, Math.max(3, block.text.split('\n').length + 1))} maxLength={28000} spellCheck={false}
      value={block.text} onChange={(event) => onText(event.target.value)} placeholder={t("Write or paste Markdown…")} />
  </>;
}

export function DocumentBody({ draft, onChange, sources, files, graphs, library, onOpenSource, preview, onPreview, previewing, canPreview }: {
  draft: RecordDraft; onChange: (update: Partial<RecordDraft>) => void; sources: WorkspaceRecord[]; files: BoardFile[]; graphs: GraphSummary[];
  library: boolean; onOpenSource: (record: WorkspaceRecord) => void; preview: string; onPreview: () => void; previewing: boolean; canPreview: boolean;
}) {
  useLanguage();
  const [adding, setAdding] = useState<ReferenceKind | null>(null);
  const [cleanup, setCleanup] = useState<{ from: string; to: string; blocks: DocBlock[] } | null>(null);
  const { blocks, layout } = draft;
  const subject = (kind: ReferenceKind) => {
    if (kind === 'source') return sources.map((source) => ({ id: source.id, name: source.title }));
    if (kind === 'graph') return graphs.map((graph) => ({ id: graph.id, name: graph.title }));
    return files.filter((file) => kind === 'file' || file.mime.startsWith('image/'));
  };
  const update = (id: string, patch: Partial<DocBlock>) => onChange({ blocks: blocks.map((block) => block.id === id ? { ...block, ...patch } : block) });
  function move(index: number, offset: number) {
    const next = [...blocks];
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    onChange({ blocks: next });
  }
  function clean() {
    const next = blocks.map((block) => block.kind === 'markdown' ? { ...block, text: cleanText(block.text) } : block);
    const changed = blocks.map((block, index) => ({ block, next: next[index] })).filter(({ block, next }) => block.text !== next.text);
    setCleanup({ from: changed.map(({ block }) => block.text).join('\n\n'), to: changed.map(({ next }) => next.text).join('\n\n'), blocks: next });
  }

  return <section className="document-body">
    <div className="record-section-top"><h3>{t("Document")}</h3><div className="record-action-row">
      <button type="button" className="secondary small" onClick={clean}><Sparkles size={14} /> {t(" Clean text")}</button>
      <button type="button" className="secondary small" disabled={!canPreview || previewing || !draft.title.trim()} onClick={onPreview}>{previewing ? t("Preparing…") : preview ? t("Close preview") : t("Print preview")}</button>
    </div></div>
    {preview ? <iframe className="record-print-preview" title={t("Print preview")} sandbox="" src={preview} /> : <>
      <div className="document-outline" aria-label={t("Document outline")}>{blocks.filter((block) => block.kind === 'heading' && block.text).map((block) =>
        <button type="button" className="secondary small" key={block.id} onClick={() => document.getElementById(`doc-block-${block.id}`)?.scrollIntoView({ block: 'nearest' })}>{block.text}</button>)}</div>
      <div className="document-blocks">{blocks.map((block, index) => <section className="document-block" id={`doc-block-${block.id}`} key={block.id}>
        <header><span>{block.kind === 'markdown' ? t("Text block") : block.kind === 'source' ? t("Source citation") : block.kind}</span><div className="record-action-row">
          <button className="icon-button" type="button" aria-label={t("Move block {0} earlier", index + 1)} disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp size={14} /></button>
          <button className="icon-button" type="button" aria-label={t("Move block {0} later", index + 1)} disabled={index === blocks.length - 1} onClick={() => move(index, 1)}><ArrowDown size={14} /></button>
          <button className="icon-button danger-icon" type="button" aria-label={t("Delete block {0}", index + 1)} onClick={() => onChange({ blocks: blocks.filter((item) => item.id !== block.id) })}><Trash2 size={14} /></button>
        </div></header>
        {block.kind === 'heading' && <div className="heading-block"><select aria-label={t("Heading level")} value={block.level} onChange={(event) => update(block.id, { level: Number(event.target.value) as 1 | 2 | 3 })}><option value={1}>{t("H1")}</option><option value={2}>{t("H2")}</option><option value={3}>{t("H3")}</option></select>
          <input aria-label={t("Heading text")} value={block.text} onChange={(event) => update(block.id, { text: event.target.value })} maxLength={350} placeholder={t("Heading")} /></div>}
        {block.kind === 'markdown' && <MarkdownBlock block={block} onText={(text) => update(block.id, { text })} />}
        {block.kind === 'divider' && <hr />}
        {block.ref && block.kind !== 'heading' && block.kind !== 'markdown' && block.kind !== 'divider' && <div className="document-reference">
          <strong>{subject(block.kind).find((item) => item.id === block.ref)?.name ?? 'Referenced entry'}</strong>
          {block.kind === 'source' && <button className="secondary small" type="button" onClick={() => { const source = sources.find((item) => item.id === block.ref); if (source) onOpenSource(source); }}>{t("Open source")}</button>}
          <input aria-label={t("Reference caption")} value={block.text} onChange={(event) => update(block.id, { text: event.target.value })} placeholder={t("Optional caption")} maxLength={400} />
        </div>}
      </section>)}</div>
      <div className="record-action-row document-insert"><Plus size={15} /><select aria-label={t("Add document block")} value="" disabled={blocks.length >= 180} onChange={(event) => {
        const extra = plainBlocks.find((entry) => entry.value === event.target.value);
        if (extra) onChange({ blocks: [...blocks, newBlock(extra.kind, extra.text)] });
        else setAdding(event.target.value as ReferenceKind);
      }}><option disabled value="">{t("Add a block…")}</option>{plainBlocks.map((item) => <option key={item.value} value={item.value}>{t(item.label)}</option>)}
        {!library && referenced.map((item) => <option key={item.value} value={item.value}>{t(item.label)}</option>)}</select></div>
    </>}
    <details className="record-layout"><summary>{t("Page layout")}</summary><div className="record-fields">
      {layoutFields.map(({ key, label, options }) => <label key={key}>{t(label)}<select aria-label={t(label)} value={layout[key]} onChange={(event) => onChange({ layout: { ...layout, [key]: event.target.value } as DocumentLayout })}>
        {options.map(([value, name]) => <option key={value} value={value}>{t(name)}</option>)}</select></label>)}
      <label>{t("Page header")}<input maxLength={100} value={layout.header} onChange={(event) => onChange({ layout: { ...layout, header: event.target.value } })} /></label>
      <label>{t("Page footer")}<input maxLength={100} value={layout.footer} onChange={(event) => onChange({ layout: { ...layout, footer: event.target.value } })} /></label>
      <label className="check-label"><input type="checkbox" checked={layout.numbering} onChange={(event) => onChange({ layout: { ...layout, numbering: event.target.checked } })} /> {t(" Page numbers")}</label>
    </div></details>
    {adding && <Dialog title={t("Insert {0}", referenced.find((item) => item.value === adding)?.label.toLowerCase())} onClose={() => setAdding(null)}>
      <div className="dialog-form form-stack"><label>{t("Choose an existing item")}<select aria-label={t("Choose a reference")} defaultValue="" onChange={(event) => {
        onChange({ blocks: [...blocks, newBlock(adding, '', event.target.value)] }); setAdding(null);
      }}><option value="" disabled>{t("Select an item…")}</option>{subject(adding).map((item) => <option value={item.id} key={item.id}>{t(item.name)}</option>)}</select></label>
        {!subject(adding).length && <p className="list-empty">{t("Add the item to the investigation first.")}</p>}</div></Dialog>}
    {cleanup && <Dialog title={t("Review local text cleanup")} onClose={() => setCleanup(null)}><div className="dialog-form form-stack">
      {cleanup.from ? <><label>{t("Before")}<textarea rows={4} readOnly value={cleanup.from} /></label><label>{t("After")}<textarea rows={4} readOnly value={cleanup.to} /></label></> : <p>{t("No spacing changes found.")}</p>}
      <div className="dialog-actions"><button type="button" className="secondary" onClick={() => setCleanup(null)}>{t("Close")}</button><button type="button" className="primary" disabled={!cleanup.from} onClick={() => { onChange({ blocks: cleanup.blocks }); setCleanup(null); }}>{t("Apply changes")}</button></div>
    </div></Dialog>}
  </section>;
}
