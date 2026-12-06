// Localized interface
import { t, useLanguage } from "../i18n";
import { lazy, Suspense, useCallback, useEffect, useId, useRef, useState, type RefObject } from 'react';
import { ArrowLeft, ArrowUpRight, Copy, Download, Eye, FileText, Paperclip, Plus, ShieldCheck, Star, Trash2, X } from 'lucide-react';
import { api, errorText, type Theme } from '../api';
import type { BoardFile, GraphSummary } from '../graph/model';
import type { RegisterGraphSave } from '../graph/useGraphSave';
import { Dialog, ErrorMessage } from '../ui';
import { DocumentBody } from './DocumentBody';
import { TransferDialog } from './TransferDialog';
import { fromBlocks } from './reportModel';
import { writingFromBlocks, writingFromSheet, writingText } from './reportWritingModel';
import { builtInTemplates, defaultDraft, heading, hypothesisStatusLabels, newBlock, sections, usesBlocks, type DocumentFormat, type RecordDraft, type RecordKind, type RefRole, type WorkspaceRecord } from './types';

const ReportPaper = lazy(() => import('./ReportPaper').then(module => ({ default: module.ReportPaper })));
const ReportWriting = lazy(() => import('./ReportWriting').then(module => ({ default: module.ReportWriting })));

type SaveState = { label: string; error?: string };
type Props = {
  caseId: string | null; kind: RecordKind; item?: WorkspaceRecord; related: WorkspaceRecord[]; templates: WorkspaceRecord[];
  initialDraft?: RecordDraft; templateTarget?: 'dossier';
  evidence: BoardFile[]; graphs: GraphSummary[]; theme: Theme; registerSave: RegisterGraphSave;
  onSaved: (item: WorkspaceRecord) => void; onClose: () => void; onOpen: (item: WorkspaceRecord) => void;
  bookmarked: boolean; bookmarkBusy: boolean; onBookmark: (item: WorkspaceRecord, enabled: boolean) => void;
  onFileRefresh: () => Promise<void>; notice: (message: string, error?: boolean) => void;
};

async function diagramPreviews(item: WorkspaceRecord, theme: Theme) {
  const ids = [...new Set(item.blocks.filter((block) => block.kind === 'graph').flatMap((block) => block.ref ? [block.ref] : []))];
  if (!ids.length || !item.caseId) return {};
  const [{ graphSvg, graphPng }, { exportImages }] = await Promise.all([import('../graph/exportImage'), import('../graph/media')]);
  const entries: [string, string][] = [];
  for (const id of ids) {
    const graph = await api.getGraph(item.caseId, id);
    const images = await exportImages(item.caseId, graph.snapshot.nodes);
    const preview = await graphPng(graphSvg(graph.snapshot, theme, images, graph.snapshot.grid));
    entries.push([id, `data:image/png;base64,${preview}`]);
  }
  return Object.fromEntries(entries);
}

function useEditor({ caseId, kind, item, initialDraft, templateTarget, onSaved, registerSave }: Pick<Props, 'caseId' | 'kind' | 'item' | 'initialDraft' | 'templateTarget' | 'onSaved' | 'registerSave'>, operation: RefObject<Promise<void> | null>) {
  const [draft, setDraft] = useState<RecordDraft>(() => item ?? initialDraft ?? { ...defaultDraft(kind), ...(templateTarget ? { fields: { target: templateTarget } } : {}) });
  const [state, setState] = useState<SaveState>({ label: item ? 'Saved' : 'New record' });
  const latest = useRef(draft);
  const stored = useRef(item);
  const modified = useRef(0);
  const saved = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  const pending = useRef<Promise<boolean> | null>(null);
  const deciding = useRef(false);

  const commit = useCallback((force = false) => {
    window.clearTimeout(timer.current);
    if (pending.current) return pending.current;
    if (!force && (!stored.current || modified.current === saved.current)) return Promise.resolve(true);
    if (stored.current && modified.current === saved.current) return Promise.resolve(true);
    pending.current = (async () => {
      try {
        do {
          const sequence = modified.current;
          setState({ label: 'Saving…' });
          const updated = await api.saveRecord(caseId, kind, stored.current?.id ?? null, { ...latest.current, revision: stored.current?.revision });
          const wasNew = !stored.current;
          stored.current = updated;
          saved.current = sequence;
          if (wasNew && sequence !== modified.current) continue;
          onSaved(updated);
        } while (saved.current !== modified.current);
        setState({ label: 'Saved' });
        return true;
      } catch (failure) {
        setState({ label: 'Save error', error: errorText(failure) });
        return false;
      }
    })().finally(() => { pending.current = null; });
    return pending.current;
  }, [caseId, kind, onSaved]);

  const scheduleSave = useCallback(() => {
    window.clearTimeout(timer.current);
    if (!deciding.current && stored.current && usesBlocks(kind) && latest.current.title.trim() && modified.current !== saved.current) {
      timer.current = window.setTimeout(() => void commit(), 650);
    }
  }, [commit, kind]);

  useEffect(() => {
    const unregister = registerSave(async (options) => {
      if (options?.preserveDraft) {
        await operation.current;
        if (!stored.current && modified.current === saved.current) return true;
        if (!latest.current.title.trim()) latest.current = { ...latest.current, title: t('New {0}', t(sections[kind].singular)) };
        return commit(true);
      }
      if (kind !== 'report' || !options || (!options.closingWindow && stored.current)) {
        await operation.current;
        return commit();
      }
      deciding.current = true;
      window.clearTimeout(timer.current);
      let cancelled = false;
      try {
        await operation.current;
        await pending.current;
        if (modified.current === saved.current) return true;
        const choice = await options.confirmReportSave();
        if (choice === 'discard') return true;
        if (choice === 'cancel') { cancelled = true; return false; }
        if (!latest.current.title.trim()) {
          setState({ label: 'Unsaved changes', error: 'Введите название отчёта перед сохранением.' });
          return false;
        }
        return await commit(true);
      } finally {
        deciding.current = false;
        if (cancelled) scheduleSave();
      }
    });
    return () => { window.clearTimeout(timer.current); unregister(); };
  }, [commit, kind, operation, registerSave, scheduleSave]);

  function update(patch: Partial<RecordDraft>) {
    latest.current = { ...latest.current, ...patch };
    setDraft(latest.current);
    modified.current += 1;
    setState({ label: 'Unsaved changes' });
    scheduleSave();
  }

  return { draft, update, state, commit, stored };
}

export function RecordEditor(props: Props) {
  useLanguage();
  const { caseId, kind, item, related, templates, evidence, graphs, theme, onSaved, onClose, onOpen, onFileRefresh, notice } = props;
  const sheetWork = useRef<Promise<void> | null>(null);
  const { draft, update, state, commit, stored } = useEditor(props, sheetWork);
  const formId = useId();
  const [action, setAction] = useState<'' | 'preview' | 'export' | 'attach' | 'transfer'>('');
  const [preview, setPreview] = useState('');
  const [focus, setFocus] = useState(false);
  const [hashes, setHashes] = useState<Record<string, { sha256: string; verified: boolean }>>({});
  const [archive, setArchive] = useState(false);
  const [transfer, setTransfer] = useState(false);
  const [transferImages, setTransferImages] = useState<Record<string, string>>({});
  const transferable = kind === 'hypothesis' || kind === 'dossier';
  const section = sections[kind];
  const bookmarkLabel = props.bookmarked ? 'Убрать отчёт из закладок' : 'Добавить отчёт в закладки';
  const document = usesBlocks(kind);
  const sheet = kind === 'report' && !['blocks', 'flow'].includes(draft.fields.reportMode) ? draft.sheet : undefined;
  const flow = kind === 'report' && draft.fields.reportMode === 'flow' ? draft.flow : undefined;
  const visual = Boolean(sheet || flow);
  const active = !item?.deletedAt;
  const sourceOptions = related.filter((entry) => entry.kind === 'source');
  const linkOptions = related.filter((entry) => entry.id !== item?.id && !entry.deletedAt && !draft.refs.some((ref) => ref.id === entry.id));
  const personalTemplates = templates.filter((entry) => !entry.deletedAt && !entry.fields.sysSchema && entry.fields.target === kind);
  const starterTemplates = builtInTemplates.filter((entry) => entry.target === kind);

  function change(patch: Partial<RecordDraft>) { setPreview(''); update(patch); }
  const field = (key: string, value: string) => change({ fields: { ...draft.fields, [key]: value } });
  function useTemplate(id: string) {
    const personal = personalTemplates.find((entry) => entry.id === id);
    const builtIn = starterTemplates.find((entry) => entry.id === id);
    if (personal && kind === 'hypothesis') change({ description: personal.description,
      fields: { ...draft.fields, reasoning: personal.blocks.map((block) => block.text).filter(Boolean).join('\n\n').slice(0, 8000) } });
    else if (personal) change({ description: personal.description, blocks: personal.blocks.map((block) => ({ ...block, id: crypto.randomUUID() })), layout: personal.layout,
      ...(kind === 'report' ? { fields: { ...draft.fields, subtitle: personal.fields.subtitle ?? '' },
        ...(sheet ? { sheet: fromBlocks(personal.blocks, draft.title, personal.description) } : {}),
        ...(flow ? { flow: writingFromBlocks(personal.blocks, draft.title, personal.description) } : {}) } : {}) });
    else if (builtIn && kind === 'hypothesis') {
      change({ fields: { ...draft.fields, reasoning: 'What is the working explanation?', supporting: 'List observations that support it.', contradicting: 'List observations that challenge it.', next: 'What should be checked next?' } });
    } else if (builtIn) {
      const blocks = builtIn.sections.flatMap((title) => [heading(t(title)), newBlock()]);
      const description = builtIn.description ? t(builtIn.description) : draft.description;
      change({ blocks, description, ...(sheet ? { sheet: fromBlocks(blocks, draft.title, description) } : {}), ...(flow ? { flow: writingFromBlocks(blocks, draft.title, description) } : {}) });
    }
  }

  async function run(task: () => Promise<unknown>) {
    try { await task(); }
    catch (failure) { notice(errorText(failure), true); }
  }

  async function output(format?: DocumentFormat) {
    if (!format && preview) { setPreview(''); return; }
    if (!item) { notice('Create the document first.', true); return; }
    setAction(format ? 'export' : 'preview');
    try {
      await sheetWork.current;
      if (!await commit()) return;
      const saved = stored.current!;
      const images = kind === 'hypothesis' || format === 'markdown' || (saved.flow && saved.fields.reportMode === 'flow') || (saved.sheet && saved.fields.reportMode !== 'blocks') ? {} : await diagramPreviews(saved, theme);
      if (format) {
        if (await api.exportDocument(caseId, saved.id, format, images)) notice('Document exported.');
      } else setPreview(await api.previewDocument(caseId, saved.id, images));
    } catch (failure) { notice(errorText(failure), true); }
    finally { setAction(''); }
  }

  async function attach() {
    if (!caseId) return;
    setAction('attach');
    try {
      const files = await api.chooseBoardFiles(caseId);
      if (files.length) {
        await onFileRefresh();
        change({ files: [...new Set([...draft.files, ...files.map((file) => file.id)])] });
      }
    } catch (failure) { notice(errorText(failure), true); }
    finally { setAction(''); }
  }

  async function prepareTransfer() {
    setAction('transfer');
    try {
      if (!await commit()) return;
      setTransferImages(kind === 'dossier' ? await diagramPreviews(stored.current!, theme) : {});
      setTransfer(true);
    } catch (failure) { notice(errorText(failure), true); }
    finally { setAction(''); }
  }

  const Details = visual ? 'details' : 'div';
  const exportMenu = document && item && <select aria-label={t("Export document")} value="" disabled={action !== ''} onChange={(event) => void output(event.target.value as DocumentFormat)}>
    <option disabled value="">{t("Export…")}</option><option value="pdf">{t("PDF")}</option><option value="html">{t("HTML")}</option><option value="markdown">{t("Markdown")}</option></select>;
  const saveButton = <button type="submit" form={formId} className="primary" disabled={!draft.title.trim() || state.label === 'Saving…'}>
    {item ? t("Save changes") : props.templateTarget ? t('Save template') : t("Create {0}", t(section.singular))}</button>;
  function blocksForWriting() {
    if (!flow || draft.blocks.some(block => block.text || block.ref)) return draft.blocks;
    return (flow.content ?? []).flatMap((node) => {
      if (node.type === 'reportImage') return [newBlock('image', node.attrs?.alt ?? '', node.attrs?.asset)];
      if (node.type === 'horizontalRule') return [newBlock('divider')];
      const text = writingText(node);
      return text ? [node.type === 'heading' ? heading(text) : newBlock('markdown', text)] : [];
    });
  }
  const paperSwitch = () => change({ sheet: draft.sheet ?? fromBlocks(blocksForWriting(), draft.title, draft.description),
    fields: { ...draft.fields, reportMode: 'pages' } });
  const writeSwitch = () => change({ flow: draft.flow ?? (draft.sheet && draft.fields.reportMode !== 'blocks'
    ? writingFromSheet(draft.sheet) : writingFromBlocks(draft.blocks, draft.title, draft.description)), fields: { ...draft.fields, reportMode: 'flow' } });

  return <section className={`panel record-editor${focus || visual ? ' record-focus' : ''}`} aria-label={t("{0} editor", t(section.singular))}>
    <div className="record-editor-header"><div className="record-action-row">
      <button type="button" className="icon-button" aria-label={t("Back to records")} onClick={() => void run(async () => { await sheetWork.current; if (await commit()) onClose(); })}><ArrowLeft size={17} /></button>
      <h2>{item ? item.title : props.templateTarget ? t('Create dossier template') : t("New {0}", t(section.singular))}</h2></div><div className="record-action-row">
      <span role="status" className="record-save">{t(state.label)}</span>
      {document && !visual && <button type="button" className="secondary small" onClick={() => setFocus(!focus)}>{focus ? t("Exit focus") : t("Focus mode")}</button>}
      {kind === 'report' && !flow && active && <button type="button" className="secondary small" onClick={() => void run(async () => { await sheetWork.current; writeSwitch(); })}>{t("Write")}</button>}
      {kind === 'report' && !sheet && active && <button type="button" className="secondary small" onClick={() => void run(async () => { await sheetWork.current; paperSwitch(); })}>{draft.sheet ? t("Page editor") : t("Create page layout")}</button>}
      {visual && active && <><button type="button" className="secondary small" disabled={!item || action !== ''} onClick={() => void output()}>{preview ? t("Close preview") : t("Print preview")}</button>{exportMenu}{saveButton}</>}
      {kind === 'report' && item && active && <button type="button" className="icon-button bookmark-star" title={bookmarkLabel} aria-label={bookmarkLabel}
        aria-pressed={props.bookmarked} disabled={props.bookmarkBusy} onClick={() => props.onBookmark(item, !props.bookmarked)}><Star size={16} /></button>}
      {item && active && <button type="button" className="icon-button" aria-label={t("Archive record")} title={t("Archive record")} onClick={() => setArchive(true)}><Trash2 size={16} /></button>}
    </div></div>
    {transferable && active && <div className="hypothesis-document-actions record-action-row">
      <button type="button" className="secondary small" disabled={!item || action !== ''} onClick={() => void output()}><Eye size={15} />{preview ? t('Back to editing') : t('Preview')}</button>
      <button type="button" className="secondary small" disabled={!item || action !== ''} onClick={() => void prepareTransfer()}><FileText size={15} />{t('Перенести в Report')}</button>
      <button type="button" className="primary small" disabled={!item || action !== ''} onClick={() => void output('pdf')}><Download size={15} />{action === 'export' ? t('Preparing…') : t('Download PDF')}</button>
      {!item && <span className="record-save">{t(kind === 'hypothesis' ? 'Save the hypothesis to preview, export or add it to a report.' : 'Save the dossier to preview, export or add it to a report.')}</span>}
    </div>}
    {transfer && caseId && item && <TransferDialog caseId={caseId} sourceId={item.id} sourceKind={kind === 'dossier' ? 'dossier' : 'hypothesis'} diagrams={transferImages} onClose={() => setTransfer(false)} onDone={report => { setTransfer(false); notice('Документ перенесен в Reports.'); onOpen(report); }} />}
    {kind === 'hypothesis' && preview && <div className="hypothesis-document-preview"><iframe className="record-print-preview" title={t('PDF preview')} sandbox="" src={preview} /></div>}
    {!active && <div className="record-editor-body"><p>{t("This entry is in Trash.")}</p><button className="secondary" onClick={() => void run(async () => { onSaved(await api.changeRecord(caseId, item!.id, 'restore')); notice('Record restored.'); })}>{t("Restore record")}</button></div>}
    {active && <form hidden={kind === 'hypothesis' && Boolean(preview)} id={formId} className={`record-editor-body form-stack${visual ? ' record-paper-form' : ''}`}
      onSubmit={(event) => { event.preventDefault(); void run(async () => { await sheetWork.current; await commit(true); }); }}>
      {props.templateTarget && <p className="dialog-description">{t('Add headings, text and tables. Your template will be available in Dossiers in every investigation.')}</p>}
      {visual && <div className="report-heading-fields"><label>{t("Title")}<input aria-label={t("Record title")} value={draft.title} maxLength={140} required placeholder={t("Name this report")}
        onChange={(event) => change({ title: event.target.value })} /></label><ErrorMessage message={state.error ?? ''} /></div>}
      <Details className={visual ? 'paper-report-details' : 'form-stack'}>
      {visual && <summary>{t("Report details")}</summary>}
      <div className="record-fields">
        {!visual && <label className="record-wide">{t("Title")}<input aria-label={t("Record title")} value={draft.title} maxLength={140} required onChange={(event) => change({ title: event.target.value })} /></label>}
        {!item && (personalTemplates.length > 0 || starterTemplates.length > 0) && <label className="record-wide">{t("Apply template")}<select aria-label={t("Apply template")} value="" onChange={(event) => useTemplate(event.target.value)}>
          <option value="">{t("Choose a template…")}</option>{starterTemplates.map((entry) => <option key={entry.id} value={entry.id}>{entry.title}</option>)}{personalTemplates.map((entry) => <option key={entry.id} value={entry.id}>{entry.title}</option>)}</select></label>}
        <label className="record-wide">{kind === 'hypothesis' ? t("Hypothesis") : t("Description")}<textarea aria-label={kind === 'hypothesis' ? t("Hypothesis") : t("Record description")} maxLength={8000} rows={document ? 2 : 3} value={draft.description} onChange={(event) => change({ description: event.target.value })} /></label>
        {section.fields.filter(({ key }) => !props.templateTarget || key !== 'target').map(({ key, label, options, multiline, input, placeholder }) => <label key={key} className={multiline ? 'record-wide' : undefined}>{t(label)}
          {options ? <select aria-label={t(label)} value={draft.fields[key] || options[0]} onChange={(event) => field(key, event.target.value)}>{options.map((option) => <option key={option} value={option}>{t(kind === 'hypothesis' && key === 'status' ? hypothesisStatusLabels[option] : option)}</option>)}</select>
            : multiline ? <textarea aria-label={t(label)} value={draft.fields[key] ?? ''} placeholder={placeholder ? t(placeholder) : undefined} maxLength={8000} rows={3} onChange={(event) => field(key, event.target.value)} />
              : <input aria-label={t(label)} type={input === 'date' ? 'date' : 'text'} inputMode={input === 'url' ? 'url' : undefined} value={draft.fields[key] ?? ''} maxLength={key === 'url' ? 2048 : 8000} placeholder={placeholder} onChange={(event) => field(key, event.target.value)} />}
        </label>)}
        <label>{t("Folder")}<input aria-label={t("Folder")} maxLength={80} value={draft.folder} placeholder={t("Optional folder name")} onChange={(event) => change({ folder: event.target.value })} /></label>
        <label>{t("Tags")}<input aria-label={t("Tags")} maxLength={300} value={draft.tags} placeholder={t("Separate with commas")} onChange={(event) => change({ tags: event.target.value })} /></label>
        <label className="check-label"><input type="checkbox" checked={draft.favorite} onChange={(event) => change({ favorite: event.target.checked })} /><Star size={14} /> {t(" Favorite")}</label>
      </div>
      {(kind === 'tool' || kind === 'source') && item && <div className="record-action-row">
        {item.fields.url && <button type="button" className="secondary small" onClick={() => void run(() => api.openRecordLink(caseId, item.id))}>{t("Open link ")}<ArrowUpRight size={14} /></button>}
        {kind === 'tool' && item.fields.command && <button type="button" className="secondary small" onClick={() => void run(async () => { await api.copyWorkspaceText(item.fields.command); notice('Command copied.'); })}><Copy size={14} /> {t(" Copy command")}</button>}
      </div>}
      {kind === 'entity' && <section className="record-edit-section"><div className="record-section-top"><h3>{t("Attributes")}</h3><button className="secondary small" type="button" disabled={draft.attributes.length >= 60} onClick={() => change({ attributes: [...draft.attributes, { name: '', value: '' }] })}><Plus size={14} /> {t(" Add attribute")}</button></div>
        {draft.attributes.map((attribute, index) => <div className="attribute-row" key={`attribute-${index}`}>
          <input aria-label={t("Attribute {0} name", index + 1)} value={attribute.name} required placeholder={t("Name")} maxLength={80} onChange={(event) => change({ attributes: draft.attributes.map((part, at) => at === index ? { ...part, name: event.target.value } : part) })} />
          <input aria-label={t("Attribute {0} value", index + 1)} value={attribute.value} placeholder={t("Value")} maxLength={1200} onChange={(event) => change({ attributes: draft.attributes.map((part, at) => at === index ? { ...part, value: event.target.value } : part) })} />
          <button className="icon-button" type="button" aria-label={t("Remove attribute {0}", index + 1)} onClick={() => change({ attributes: draft.attributes.filter((_, at) => at !== index) })}><X size={14} /></button>
        </div>)}
      </section>}
      {caseId && <section className="record-edit-section"><div className="record-section-top"><h3>{t("Related records")}</h3><select aria-label={t("Link a record")} value="" onChange={(event) => change({ refs: [...draft.refs, { id: event.target.value, role: 'related' }] })}>
        <option disabled value="">{t("Link an entry…")}</option>{linkOptions.map((entry) => <option key={entry.id} value={entry.id}>{t(sections[entry.kind].singular)} · {entry.title}</option>)}</select></div>
        {draft.refs.map((ref) => { const linked = related.find((entry) => entry.id === ref.id); return <div className="linked-entry" key={ref.id}>
          <button type="button" className="text-button" onClick={() => { if (linked) onOpen(linked); }}>{linked?.title ?? 'Linked entry'} <ArrowUpRight size={12} /></button>
          {kind === 'hypothesis' && <select aria-label={t("Evidence role for {0}", linked?.title ?? 'entry')} value={ref.role} onChange={(event) => change({ refs: draft.refs.map((part) => part.id === ref.id ? { ...part, role: event.target.value as RefRole } : part) })}>
            <option value="related">{t("Related")}</option><option value="support">{t("Supporting")}</option><option value="contradict">{t("Contradicting")}</option></select>}
          <button className="icon-button" type="button" aria-label={t("Unlink {0}", linked?.title ?? 'entry')} onClick={() => change({ refs: draft.refs.filter((part) => part.id !== ref.id) })}><X size={14} /></button>
        </div>; })}
      </section>}
      {caseId && <section className="record-edit-section"><div className="record-section-top"><h3>{t("Evidence files")}</h3><div className="record-action-row">
        <select aria-label={t("Link evidence file")} value="" onChange={(event) => change({ files: [...draft.files, event.target.value] })}><option value="" disabled>{t("Use existing file…")}</option>{evidence.filter((file) => !draft.files.includes(file.id)).map((file) => <option key={file.id} value={file.id}>{file.name}</option>)}</select>
        <button type="button" className="secondary small" disabled={action === 'attach'} onClick={() => void attach()}><Paperclip size={14} /> {t(" Attach files")}</button></div></div>
        {draft.files.map((id) => { const file = evidence.find((entry) => entry.id === id); const hash = hashes[id]; return <div className="evidence-entry" key={id}>
          <div className="linked-entry"><strong>{file?.name ?? 'Attachment'}</strong><button type="button" className="icon-button" aria-label={t("Verify {0}", file?.name ?? 'attachment')} title={t("Verify SHA-256")} onClick={() => void run(async () => { const verified = await api.verifyEvidence(caseId, id); setHashes((values) => ({ ...values, [id]: verified })); })}><ShieldCheck size={15} /></button>
            <button type="button" className="icon-button" aria-label={t("Save {0}", file?.name ?? 'attachment')} onClick={() => void run(() => api.saveBoardFile(caseId, id))}><Download size={15} /></button>
            <button type="button" className="icon-button" aria-label={t("Detach {0}", file?.name ?? 'attachment')} onClick={() => change({ files: draft.files.filter((entry) => entry !== id) })}><X size={15} /></button></div>
          {hash && <p className="evidence-hash" role="status"><strong>{hash.verified ? t("SHA-256 verified") : t("SHA-256 mismatch")}</strong> <code>{hash.sha256}</code></p>}
        </div>; })}
      </section>}
      {visual && <div className="record-action-row">
        <button type="button" className="secondary small" onClick={() => void run(async () => {
          await sheetWork.current;
          change({ blocks: blocksForWriting(), fields: { ...draft.fields, reportMode: 'blocks' } });
        })}>{t("Block editor")}</button>
        {item && <button type="button" className="secondary small" onClick={() => void run(async () => {
          await sheetWork.current;
          if (await commit()) { onSaved(await api.changeRecord(caseId, item.id, 'duplicate')); notice('Record duplicated.'); }
        })}><Copy size={14} /> {t(" Duplicate report")}</button>}
      </div>}
      </Details>
      {sheet && caseId && <><div hidden={Boolean(preview)}><Suspense fallback={<p role="status">{t("Opening page editor…")}</p>}>
        <ReportPaper caseId={caseId} sheet={sheet} files={evidence} pending={sheetWork} onChange={(next) => change({ sheet: next })} onFiles={onFileRefresh} notice={notice} />
      </Suspense></div>{preview && <div className="paper-report-preview"><iframe className="record-print-preview" title={t("Print preview")} sandbox="" src={preview} /></div>}</>}
      {flow && caseId && <><div hidden={Boolean(preview)}><Suspense fallback={<p role="status">{t("Opening writing editor…")}</p>}>
        <ReportWriting caseId={caseId} content={flow} layout={draft.layout} files={evidence} autoFocus={!item} pending={sheetWork} onChange={(next) => change({ flow: next })} onFiles={onFileRefresh} notice={notice} reportStyle={draft.fields.reportStyle} />
      </Suspense></div>{preview && <div className="paper-report-preview"><iframe className="record-print-preview" title={t("Print preview")} sandbox="" src={preview} /></div>}</>}
      {document && !visual && <DocumentBody draft={draft} onChange={change} sources={sourceOptions} files={evidence} graphs={graphs} library={!caseId} onOpenSource={onOpen}
        preview={preview} previewing={action === 'preview'} canPreview={Boolean(item)} onPreview={() => void output()} />}
      {!visual && <><ErrorMessage message={state.error ?? ''} />
      <div className="record-editor-footer record-action-row">
        {item && <button className="secondary" type="button" onClick={() => void run(async () => { if (await commit()) { onSaved(await api.changeRecord(caseId, item.id, 'duplicate')); notice('Record duplicated.'); } })}><Copy size={14} /> {t(" Duplicate")}</button>}
        {exportMenu}
        {saveButton}
      </div></>}
    </form>}
    {archive && item && <Dialog title={t("Move record to Trash?")} onClose={() => setArchive(false)}><div className="dialog-form form-stack">
      <p>“{item.title}{t("” stays available in this section’s Trash.")}</p><div className="dialog-actions"><button className="secondary" onClick={() => setArchive(false)}>{t("Cancel")}</button><button className="danger" onClick={() => void run(async () => {
        await sheetWork.current;
        if (!await commit()) return;
        onSaved(await api.changeRecord(caseId, item.id, 'delete')); setArchive(false); onClose(); notice('Record moved to Trash.');
      })}>{t("Move to Trash")}</button></div>
    </div></Dialog>}
  </section>;
}
