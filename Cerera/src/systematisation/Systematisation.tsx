// Localized interface
import { t, useLanguage } from "../i18n";
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowUpRight, Building2, Check, ClipboardList, Clock3, Copy, Download, Eye, FileText, MapPin, MessageCircle, Pencil, Plus, Save, ShieldAlert, Trash2, UserRound, X } from 'lucide-react';
import { api, dateLabel, errorText, type CaseItem } from '../api';
import { CaseRows } from '../Cases';
import type { RegisterGraphSave } from '../graph/useGraphSave';
import { defaultDraft, type RecordDraft, type WorkspaceRecord } from '../records/types';
import { Dialog, ErrorMessage } from '../ui';
import { emptyData, templateFields, templateForRecord, templateLabel, templates, type ReportData, type Template } from './model';
import { normalizeCustomTemplate } from '../../desktop/systematisation-schema.mjs';
import { TemplateEditor } from './TemplateEditor';
import './systematisation.css';
import { TransferDialog } from '../records/TransferDialog';

const icons: Record<string, typeof UserRound> = { person: UserRound, company: Building2, incident: ShieldAlert, chronology: Clock3, social: MessageCircle, location: MapPin, custom: ClipboardList };
type CardType = { template: Template; record?: WorkspaceRecord };

function newCardType(source?: Template): Template {
  return source ? { ...source, id: `custom-${crypto.randomUUID()}`, title: templateLabel(source, source.title), description: templateLabel(source, source.description), sections: source.sections.map(section => ({ ...section, title: templateLabel(source, section.title), ...(section.fields ? { fields: section.fields.map(([key, label, type]) => [key, templateLabel(source, label), type ?? 'text']) } : { columns: section.columns!.map(([key, label, type]) => [key, templateLabel(source, label), type ?? 'text']) }) })) }
    : { id: `custom-${crypto.randomUUID()}`, title: '', description: '', icon: 'custom', sections: [{ id: 'main', title: '', fields: [['name', '', 'text']] }] };
}

type Props = { caseItem: CaseItem | null; cases: CaseItem[]; onChoose: (item: CaseItem) => void; target: string | null; registerSave: RegisterGraphSave; notice: (message: string, error?: boolean) => void; onOpenReport:(item:WorkspaceRecord) => void };

function ReportPreview({ caseId, item, onClose }: { caseId:string; item:WorkspaceRecord; onClose:()=>void }) {
  useLanguage();
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setUrl(''); setError('');
    void api.previewDocument(caseId, item.id, {}).then(value => { if (active) setUrl(value); })
      .catch(failure => { if (active) setError(errorText(failure)); });
    return () => { active = false; };
  }, [caseId, item.id, attempt]);
  return <Dialog title={t('PDF preview')} onClose={onClose}><div className="dialog-form sys-list-preview">
    <p className="dialog-description">{item.title}</p>
    <ErrorMessage message={error}/>
    {error ? <button className="secondary" onClick={() => setAttempt(value => value + 1)}>{t('Retry')}</button>
      : url ? <iframe title={t('Structured report preview')} sandbox="" src={url}/>
      : <p role="status">{t('Preparing…')}</p>}
    <div className="dialog-actions"><button className="secondary" onClick={onClose}>{t('Close')}</button></div>
  </div></Dialog>;
}

export function Systematisation({ caseItem, cases, onChoose, target, registerSave, notice, onOpenReport }: Props) {
  useLanguage();
  const [items, setItems] = useState<WorkspaceRecord[]>([]);
  const [editing, setEditing] = useState<{ key: string; template: Template; item?: WorkspaceRecord } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [reload, setReload] = useState(0);
  const [trash, setTrash] = useState(false);
  const [previewItem, setPreviewItem] = useState<WorkspaceRecord | null>(null);
  const [customTypes, setCustomTypes] = useState<CardType[]>([]);
  const [typeEditor, setTypeEditor] = useState<CardType | null>(null);
  const [removeType, setRemoveType] = useState<CardType | null>(null);
  const [typeBusy, setTypeBusy] = useState(false);
  const [typeError, setTypeError] = useState('');
  useEffect(() => {
    if (!caseItem) return;
    let active = true;
    setLoading(true); setError('');
    void Promise.all([api.listRecords(caseItem.id, 'dossier'), api.listRecords(null, 'template')]).then(([entries, library]) => {
      const cardTypes = library.filter(entry => !entry.deletedAt && entry.fields.sysSchema).map(record => ({ record, template: normalizeCustomTemplate(record.fields.sysSchema) }));
      if (active) { setItems(entries.filter(entry => Boolean(entry.fields.sysTemplate))); setCustomTypes(cardTypes); }
    }).catch(failure => { if (active) setError(errorText(failure)); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [caseItem?.id, reload]);
  const open = useCallback((item: WorkspaceRecord) => {
    const template = templateForRecord(item);
    if (template) setEditing({ key: item.id, template, item });
  }, []);
  useEffect(() => {
    if (!target || !caseItem) return;
    let active = true;
    void api.getRecord(caseItem.id, target).then(found => {
      if (!active) return;
      if (found.deletedAt || !found.fields.sysTemplate) throw new Error('This structured report is no longer available.');
      setItems(entries => entries.some(entry => entry.id === found.id) ? entries.map(entry => entry.id === found.id ? found : entry) : [found, ...entries]);
      open(found);
    }).catch(failure => { if (active) setError(errorText(failure)); });
    return () => { active = false; };
  }, [target, caseItem?.id, open]);
  const saved = (item: WorkspaceRecord) => setItems(entries => entries.some(entry => entry.id === item.id) ? entries.map(entry => entry.id === item.id ? item : entry) : [item, ...entries]);
  async function saveCardType(template: Template) {
    const record = typeEditor?.record;
    const result = await api.saveRecord(null, 'template', record?.id ?? null, { ...(record ?? defaultDraft('template')), title: template.title, description: template.description, fields: { target: 'dossier', sysSchema: JSON.stringify(template) }, blocks: [], revision: record?.revision });
    setCustomTypes(entries => record ? entries.map(entry => entry.record?.id === record.id ? { template, record: result } : entry) : [...entries, { template, record: result }]);
    setTypeEditor(null); notice('Card type saved.');
  }
  if (!caseItem) return <><div className="page-intro"><div><h1>{t("Systematisation")}</h1><p>{t("Turn your findings into a structured report. Choose an investigation to begin.")}</p></div></div>
    <section className="panel"><div className="panel-heading"><h2>{t("Investigations")}</h2></div><CaseRows items={cases} onSelect={onChoose} empty={t("Create an investigation to start a report.")} /></section></>;
  if (editing) return <ReportForm key={editing.key} caseItem={caseItem} template={editing.template} item={editing.item} registerSave={registerSave} onSaved={saved} onClose={() => setEditing(null)} notice={notice} onOpenReport={onOpenReport} />;
  const visible = items.filter(item => Boolean(item.deletedAt) === trash && `${item.title} ${item.fields.sysData} ${item.fields.sysTemplate}`.toLocaleLowerCase().includes(query.toLocaleLowerCase())).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const cardTypes: CardType[] = [...templates.map(template => ({ template })), ...customTypes];
  return <div className="sys-workspace">
    <div className="page-intro"><div><h1>{t("Systematisation")}</h1><p>{t("Choose a template, organise your findings and download a finished PDF.")}</p></div><span className="sys-case"><ClipboardList size={15} /> {caseItem.title}</span></div>
    <div className="sys-section-label"><span>{t("01 / Start a report")}</span><div className="sys-actions"><small>{t('{0} card types', cardTypes.length)}</small><button className="secondary small" disabled={loading || Boolean(error)} onClick={() => setTypeEditor({ template: newCardType() })}><Plus size={15}/>{t('Create card type')}</button></div></div>
    <div className="sys-templates">{cardTypes.map(entry => { const { template, record } = entry; const Icon = icons[template.icon] ?? ClipboardList; return <div className="sys-template-card" key={record?.id ?? template.id}>
      <button className="sys-template" disabled={loading || Boolean(error)} onClick={() => setEditing({ key: crypto.randomUUID(), template })}>
        <div className="sys-template-top"><Icon size={21} strokeWidth={1.5} /><ArrowUpRight size={16} /></div><h2>{templateLabel(template, template.title)}</h2><p>{templateLabel(template, template.description)}</p><small>{template.sections.length} {t(" sections ")}<span>{t("Fill template →")}</span></small>
      </button><div className="sys-template-controls"><span>{record ? t('Custom card type') : t('Built-in card type')}</span><div className="sys-actions">
        <button className="icon-button" disabled={loading || Boolean(error)} aria-label={t('Copy card type {0}', templateLabel(template, template.title))} title={t('Create a custom copy')} onClick={() => setTypeEditor({ template: newCardType(template) })}><Copy size={14}/></button>
        {record && <><button className="icon-button" disabled={loading || Boolean(error)} aria-label={t('Edit card type {0}', template.title)} title={t('Edit card type')} onClick={() => setTypeEditor(entry)}><Pencil size={14}/></button><button className="icon-button" disabled={loading || Boolean(error)} aria-label={t('Delete card type {0}', template.title)} title={t('Delete card type')} onClick={() => { setTypeError(''); setRemoveType(entry); }}><Trash2 size={14}/></button></>}
      </div></div>
    </div>; })}<button className="sys-template sys-template-add" disabled={loading || Boolean(error)} onClick={() => setTypeEditor({ template: newCardType() })}><Plus size={25}/><h2>{t('Create card type')}</h2><p>{t('Your own name, sections, fields and tables.')}</p></button></div>
    <div className="sys-section-label"><span>{t("02 / Your reports")}</span><div className="sys-actions"><input type="search" aria-label={t("Search structured reports")} placeholder={t("Search reports…")} value={query} onChange={event => setQuery(event.target.value)} /><button className="secondary small" aria-pressed={trash} onClick={() => setTrash(!trash)}><Trash2 size={14} /> {trash ? t("Show reports") : t("Trash")}</button></div></div>
    <ErrorMessage message={error} />{error && <button className="secondary" onClick={() => setReload(value => value + 1)}>{t("Retry")}</button>}
    <section className="panel sys-report-list">{loading ? <p className="list-empty" role="status">{t("Loading reports…")}</p> : visible.length ? visible.map(item => <div className="sys-report-row" key={item.id}>
      <FileText size={19} /><button className="sys-report-open" disabled={trash} onClick={() => open(item)}><strong>{item.title}</strong><small>{(() => { const template = templateForRecord(item); return template ? templateLabel(template, template.title) : item.fields.sysTemplate; })()} · {dateLabel(item.updatedAt)}</small></button>
      {!trash && <button className="secondary small" onClick={() => setPreviewItem(item)}><Eye size={15}/>{t('Preview')}</button>}
      <button className="icon-button" title={trash ? t("Restore report") : t("Move report to trash")} aria-label={`${trash ? 'Restore' : 'Delete'} ${item.title}`} onClick={() => void api.changeRecord(caseItem.id, item.id, trash ? 'restore' : 'delete').then(saved).catch(failure => notice(errorText(failure), true))}>{trash ? <ArrowUpRight size={16} /> : <Trash2 size={15} />}</button>
    </div>) : <div className="sys-empty"><ClipboardList size={26} strokeWidth={1.3} /><h2>{trash ? t("Trash is empty") : query ? t("No matching reports") : t("Your findings, organised.")}</h2><p>{trash ? t("Deleted reports will appear here.") : query ? t("Try a different search.") : t("Choose a template above to create your first report.")}</p></div>}</section>
    {previewItem && <ReportPreview key={previewItem.id} caseId={caseItem.id} item={previewItem} onClose={() => setPreviewItem(null)}/>}
    {typeEditor && <TemplateEditor key={typeEditor.record?.id ?? typeEditor.template.id} initial={typeEditor.template} existing={Boolean(typeEditor.record)} onSave={saveCardType} onClose={() => setTypeEditor(null)}/>}
    {removeType && <Dialog title={t('Delete card type')} busy={typeBusy} onClose={() => setRemoveType(null)}><div className="dialog-form"><p className="dialog-description">{t('Delete card type {0}? Existing reports will keep their structure and findings.', removeType.template.title)}</p><ErrorMessage message={typeError}/><div className="dialog-actions"><button className="secondary" disabled={typeBusy} onClick={() => setRemoveType(null)}>{t('Cancel')}</button><button className="primary" disabled={typeBusy} onClick={() => {
      setTypeBusy(true); setTypeError('');
      void api.changeRecord(null, removeType.record!.id, 'delete').then(() => { setCustomTypes(entries => entries.filter(entry => entry.record?.id !== removeType.record!.id)); setRemoveType(null); notice('Card type deleted.'); }).catch(failure => setTypeError(errorText(failure))).finally(() => setTypeBusy(false));
    }}>{t('Delete card type')}</button></div></div></Dialog>}
  </div>;
}

function ReportForm({ caseItem, template, item, registerSave, onSaved, onClose, notice, onOpenReport }: { caseItem: CaseItem; template: Template; item?: WorkspaceRecord; registerSave: RegisterGraphSave; onSaved: (item: WorkspaceRecord) => void; onClose: () => void; notice: Props['notice']; onOpenReport:Props['onOpenReport'] }) {
  useLanguage();
  const [data, setData] = useState<ReportData>(() => item ? JSON.parse(item.fields.sysData) : emptyData(template));
  const [title, setTitle] = useState(item?.title ?? templateLabel(template, template.title));
  const [description, setDescription] = useState(item?.description ?? '');
  const [status, setStatus] = useState('Saved');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState('');
  const [transfer, setTransfer] = useState(false);
  const initial: RecordDraft = { ...(item ?? defaultDraft('dossier')), title, description, fields: { ...templateFields(template), sysData: JSON.stringify(data) }, blocks: [] };
  const latest = useRef({ draft: initial, sequence: item ? 0 : 1 });
  const persisted = useRef({ item, sequence: 0 });
  const inFlight = useRef<Promise<boolean> | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const onSavedRef = useRef(onSaved); onSavedRef.current = onSaved;
  const flush = useCallback((): Promise<boolean> => {
    window.clearTimeout(timer.current);
    if (inFlight.current) return inFlight.current;
    inFlight.current = (async () => {
      try {
        while (latest.current.sequence !== persisted.current.sequence) {
          const { draft, sequence } = latest.current;
          setStatus('Saving…'); setError('');
          const result = await api.saveRecord(caseItem.id, 'dossier', persisted.current.item?.id ?? null, { ...draft, title: draft.title.trim() || templateLabel(template, template.title), revision: persisted.current.item?.revision });
          persisted.current = { item: result, sequence }; onSavedRef.current(result);
        }
        setStatus('Saved'); return true;
      } catch (failure) { setStatus('Not saved'); setError(errorText(failure)); return false; }
    })().finally(() => { inFlight.current = null; });
    return inFlight.current;
  }, [caseItem.id, template.title]);
  useEffect(() => { const unregister = registerSave(flush); return () => { window.clearTimeout(timer.current); unregister(); }; }, [registerSave, flush]);
  function change(nextData = data, nextTitle = title, nextDescription = description) {
    setData(nextData); setTitle(nextTitle); setDescription(nextDescription); setPreview('');
    latest.current = { draft: { ...latest.current.draft, title: nextTitle, description: nextDescription, fields: { ...templateFields(template), sysData: JSON.stringify(nextData) } }, sequence: latest.current.sequence + 1 };
    setStatus('Unsaved changes'); window.clearTimeout(timer.current); timer.current = window.setTimeout(() => void flush(), 700);
  }
  async function output(download: boolean) {
    setBusy(true);
    try {
      if (!await flush()) return;
      const id = persisted.current.item!.id;
      if (download) { if (await api.exportDocument(caseItem.id, id, 'pdf', {})) notice('PDF report exported.'); }
      else setPreview(await api.previewDocument(caseItem.id, id, {}));
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }
  function updateField(sectionId: string, key: string, value: string) { change({ ...data, [sectionId]: { ...data[sectionId] as Record<string, string>, [key]: value } }); }
  function updateRow(sectionId: string, index: number, key: string, value: string) { change({ ...data, [sectionId]: (data[sectionId] as Record<string, string>[]).map((row, i) => i === index ? { ...row, [key]: value } : row) }); }
  function scrollToSection(id: string) { document.getElementById(id)?.scrollIntoView({ block: 'start' }); }
  const completed = template.sections.filter(section => { const entry = data[section.id]; return (Array.isArray(entry) ? entry.flatMap(row => Object.values(row)) : Object.values(entry)).some(value => value.trim()); }).length;
  return <div className="sys-workspace sys-editor">
    <div className="sys-editor-toolbar"><button className="text-button" disabled={busy} onClick={() => void flush().then(ok => { if (ok) onClose(); })}><ArrowLeft size={15} /> {t(" All reports")}</button><div className="sys-actions"><span role="status" className="sys-save-status">{status === 'Saved' && <Check size={14} />}{t(status)}</span><button className="secondary" disabled={busy} onClick={() => void flush()}><Save size={15} /> {t(" Save")}</button><button className="secondary" disabled={busy} onClick={() => void output(false)}><Eye size={15} /> {t(" Preview")}</button><button className="secondary" disabled={busy} onClick={() => void flush().then(ok => { if (ok) setTransfer(true); })}><FileText size={15} /> {t(" Перенести в Report")}</button><button className="primary" disabled={busy} onClick={() => void output(true)}><Download size={15} /> {busy ? t("Preparing…") : t("Download PDF")}</button></div></div>
    <ErrorMessage message={error} />
    {transfer && persisted.current.item && <TransferDialog caseId={caseItem.id} sourceId={persisted.current.item.id} onClose={() => setTransfer(false)} onDone={report => { setTransfer(false); notice('Документ перенесен в Reports.'); onOpenReport(report); }} />}
    <div className="sys-editor-heading"><span className="sys-eyebrow">{templateLabel(template, template.title)}</span><input className="sys-title" aria-label={t("Report title")} maxLength={140} value={title} onChange={event => change(data, event.target.value)} placeholder={t("Report title")} /><p>{caseItem.title} · {completed} {t(" of ")}{template.sections.length} {t(" sections filled")}</p></div>
    {preview ? <section className="sys-preview"><div><h2>{t("PDF preview")}</h2><button className="secondary small" onClick={() => setPreview('')}><X size={14} /> {t(" Back to editing")}</button></div><iframe title={t("Structured report preview")} sandbox="" src={preview} /></section> : <div className="sys-editor-grid"><nav className="sys-outline" aria-label={t("Report sections")}><small>{t("CONTENTS")}</small><button onClick={() => scrollToSection('sys-introduction')}>{t("Report summary")}</button>{template.sections.map((section, index) => <button onClick={() => scrollToSection(`sys-${section.id}`)} key={section.id}><span>{String(index + 1).padStart(2, '0')}</span>{templateLabel(template, section.title)}</button>)}<p>{t("Only filled fields and rows appear in the PDF.")}</p></nav>
      <div className="sys-sections"><section className="panel sys-form-section" id="sys-introduction"><h2>{t("Report summary")}</h2><label>{t("Introduction / scope")}<textarea rows={3} maxLength={8000} value={description} onChange={event => change(data, title, event.target.value)} placeholder={t("Optional introduction to the report…")} /></label></section>
        {template.sections.map((section, sectionIndex) => <section className="panel sys-form-section" id={`sys-${section.id}`} key={section.id}><div className="sys-form-section-head"><h2><span>{String(sectionIndex + 1).padStart(2, '0')}</span>{templateLabel(template, section.title)}</h2>{section.columns && <button className="secondary small" disabled={(data[section.id] as unknown[]).length >= 150} onClick={() => change({ ...data, [section.id]: [...data[section.id] as Record<string, string>[], Object.fromEntries(section.columns!.map(([key]) => [key, '']))] })}><Plus size={14} /> {t(" Add row")}</button>}</div>
          {section.fields && <div className="sys-fields">{section.fields.map(([key, label, type]) => <label className={type === 'textarea' ? 'sys-wide' : ''} key={key}>{templateLabel(template, label)}{type === 'textarea' ? <textarea rows={4} maxLength={4000} value={(data[section.id] as Record<string, string>)[key]} onChange={event => updateField(section.id, key, event.target.value)} /> : <input type={type === 'date' ? 'date' : 'text'} maxLength={4000} value={(data[section.id] as Record<string, string>)[key]} onChange={event => updateField(section.id, key, event.target.value)} />}</label>)}</div>}
          {section.columns && <>{(data[section.id] as unknown[]).length ? <div className="sys-table-scroll"><table className="sys-table"><thead><tr>{section.columns.map(([key, label]) => <th key={key}>{templateLabel(template, label)}</th>)}<th><span className="sys-sr-only">{t("Remove")}</span></th></tr></thead><tbody>{(data[section.id] as Record<string, string>[]).map((row, index) => <tr key={index}>{section.columns!.map(([key, label]) => <td key={key}><textarea rows={2} maxLength={4000} aria-label={t("{0}, row {1}, {2}", templateLabel(template, section.title), index + 1, templateLabel(template, label))} value={row[key]} onChange={event => updateRow(section.id, index, key, event.target.value)} /></td>)}<td><button className="icon-button" aria-label={t("Remove row {0} from {1}", index + 1, templateLabel(template, section.title))} onClick={() => change({ ...data, [section.id]: (data[section.id] as Record<string, string>[]).filter((_, i) => i !== index) })}><X size={14} /></button></td></tr>)}</tbody></table></div> : <p className="sys-table-empty">{t("No entries yet. Add a row to record your findings.")}</p>}{/HLR|SMTP/.test(section.title) && <small className="sys-field-note">{t("Record the results of your checks here.")}</small>}</>}
        </section>)}
      </div></div>}
  </div>;
}
