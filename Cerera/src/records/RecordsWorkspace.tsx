// Localized interface
import { t, useLanguage } from "../i18n";
import { lazy, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Archive, ArrowUpRight, ClipboardList, Files, FolderClosed, LayoutGrid, List, Pencil, Plus, Search, Star } from 'lucide-react';
import { api, dateLabel, errorText, type CaseItem, type ReportBookmark, type Theme } from '../api';
import { CaseRows } from '../Cases';
import { FolderNameDialog, OrganizedList } from '../Organization';
import type { BoardFile, GraphSummary } from '../graph/model';
import type { RegisterGraphSave, SaveGraph } from '../graph/useGraphSave';
import { ErrorMessage } from '../ui';
import { builtInDossierTemplates, builtInTemplates, defaultDraft, heading, hypothesisStatuses, hypothesisStatusLabels, newBlock, sections, type BuiltInTemplate, type RecordDraft, type RecordKind, type WorkspaceRecord } from './types';
import './records.css';

const RecordEditor = lazy(() => import('./RecordEditor').then(module => ({ default: module.RecordEditor })));

export function RecordLanding({ kind, cases, onChoose }: { kind: RecordKind; cases: CaseItem[]; onChoose: (item: CaseItem) => void }) {
  useLanguage();
  return <><div className="page-intro"><div><h1>{t(sections[kind].name)}</h1><p>{t("Choose an investigation to open this section.")}</p></div></div>
    <section className="panel"><div className="panel-heading"><div className="panel-title"><FolderClosed size={16} /><h2>{t("Investigations")}</h2></div></div>
      <CaseRows items={cases} onSelect={onChoose} empty={t("Create an investigation to start adding records.")} /></section></>;
}

type Props = {
  kind: RecordKind; caseId: string | null; target: { id: string } | null; theme: Theme; registerSave: RegisterGraphSave; flush: SaveGraph;
  bookmarks: ReportBookmark[]; bookmarkBusy: boolean; onBookmark: (item: WorkspaceRecord, enabled: boolean) => void;
  onRecordSaved: (item: WorkspaceRecord) => void;
  onOpen: (entry: WorkspaceRecord) => void; notice: (message: string, error?: boolean) => void;
};

export function RecordsWorkspace({ kind, caseId, target, theme, registerSave, flush, bookmarks, bookmarkBusy, onBookmark, onRecordSaved, onOpen, notice }: Props) {
  useLanguage();
  const section = sections[kind];
  const [items, setItems] = useState<WorkspaceRecord[]>([]);
  const [files, setFiles] = useState<BoardFile[]>([]);
  const [graphs, setGraphs] = useState<GraphSummary[]>([]);
  const [templates, setTemplates] = useState<WorkspaceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState('');
  const [selected, select] = useState<string | null>(target?.id ?? null);
  const [create, setCreate] = useState(false);
  const [creationDraft, setCreationDraft] = useState<RecordDraft | undefined>();
  const [templateEditor, setTemplateEditor] = useState<{ key: string; item?: WorkspaceRecord } | null>(null);
  const [layout, setLayout] = useState<'list' | 'cards'>(kind === 'entity' || kind === 'hypothesis' ? 'list' : 'cards');
  const [query, setQuery] = useState('');
  const searchQuery = useDeferredValue(query.trim().toLocaleLowerCase());
  const [category, setCategory] = useState('');
  const [folder, setFolder] = useState('');
  const [sort, setSort] = useState('recent');
  const [favorite, setFavorite] = useState(false);
  const [trash, setTrash] = useState(false);
  const [rename, setRename] = useState(false);
  const [evidenceLibrary, setEvidenceLibrary] = useState(false);

  useEffect(() => {
    let current = true;
    setLoading(true); setError('');
    const scope = api.listRecords(caseId);
    const assets = caseId ? api.listEvidence(caseId) : Promise.resolve([]);
    const boards = caseId ? api.listGraphs(caseId) : Promise.resolve([]);
    const personalTemplates = caseId && ['dossier', 'report', 'hypothesis'].includes(kind) ? api.listRecords(null, 'template') : Promise.resolve([]);
    void Promise.all([scope, assets, boards, personalTemplates]).then(([entries, evidence, diagrams, localTemplates]) => {
      if (current) { setItems(entries); setFiles(evidence); setGraphs(diagrams); setTemplates(localTemplates); }
    }).catch((failure) => { if (current) setError(errorText(failure)); }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [caseId, kind, reload]);
  useEffect(() => { if (target) { select(target.id); setCreate(false); } }, [target]);

  const onSaved = useCallback((item: WorkspaceRecord) => {
    setItems((old) => old.some((entry) => entry.id === item.id) ? old.map((entry) => entry.id === item.id ? item : entry) : [...old, item]);
    setCreate(false);
    select(item.id);
    onRecordSaved(item);
  }, [onRecordSaved]);
  const current = items.find((item) => item.id === selected && item.kind === kind);
  const field = kind === 'hypothesis' ? 'status' : kind === 'template' ? 'target' : kind === 'tool' ? 'type' : 'category';
  const labelOf = (item: WorkspaceRecord) => item.fields[field] || section.singular;
  const all = useMemo(() => items.filter((item) => item.kind === kind && !item.fields.sysTemplate && !item.fields.sysSchema && Boolean(item.deletedAt) === trash), [items, kind, trash]);
  const categories = useMemo(() => [...new Set(all.map(item => item.fields[field] || section.singular))].sort(), [all, field, section.singular]);
  const folders = useMemo(() => [...new Set(all.map((item) => item.folder).filter(Boolean))].sort(), [all]);
  const searching = Boolean(searchQuery);
  const searchText = useMemo(() => searching ? new Map(all.map(item => [item.id,
    [item.title, item.description, item.tags, item.folder, ...Object.values(item.fields), ...item.attributes.flatMap(({ name, value }) => [name, value]),
      ...item.blocks.map((block) => block.text), writingText(item.flow), ...(item.sheet?.pages.flatMap((page) => page.objects.flatMap((object) => object.kind === 'image' ? [] : [object.text])) ?? [])]
      .join('\n').toLocaleLowerCase()])) : null, [all, searching]);
  const matching = useMemo(() => all.filter((item) => (!favorite || item.favorite) && (!category || (item.fields[field] || section.singular) === category) && (!folder || item.folder === folder)
    && (!searchQuery || searchText?.get(item.id)?.includes(searchQuery)))
    .sort((a, b) => sort === 'name' ? a.title.localeCompare(b.title, undefined, { numeric: true }) : b.updatedAt.localeCompare(a.updatedAt)),
  [all, favorite, category, field, section.singular, folder, searchQuery, searchText, sort]);
  const sourceIds = useMemo(() => new Set(items.filter(item => item.kind === 'source').map(item => item.id)), [items]);
  const liveIds = useMemo(() => new Set(items.filter(item => !item.deletedAt).map(item => item.id)), [items]);
  const hypothesisNumbers = useMemo(() => new Map(items.filter(item => item.kind === 'hypothesis')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
    .map((item, index) => [item.id, `H-${String(index + 1).padStart(3, '0')}`])), [items]);
  const statusLabel = (status: string) => t(hypothesisStatusLabels[status] ?? status);

  async function run(action: () => Promise<void>) {
    try { if (await flush()) await action(); }
    catch (failure) { notice(errorText(failure), true); }
  }

  function pick(id: string) { void run(async () => { select(id); setCreate(false); }); }
  function showCreate(template?: WorkspaceRecord) { void run(async () => {
    setCreationDraft(template ? { ...defaultDraft('dossier'), description: template.description,
      blocks: template.blocks.map(block => ({ ...block, id: crypto.randomUUID() })), layout: { ...template.layout } } : undefined);
    select(null); setCreate(true);
  }); }
  function useBuiltInDossier(template: BuiltInTemplate) { void run(async () => {
    setCreationDraft({ ...defaultDraft('dossier'), description: t(template.description ?? ''),
      blocks: template.sections.flatMap(title => [heading(t(title)), newBlock()]) });
    select(null); setCreate(true);
  }); }
  function close() { select(null); setCreate(false); }
  function editTemplate(item?: WorkspaceRecord) { void run(async () => {
    close(); setTemplateEditor({ key: item?.id ?? crypto.randomUUID(), item });
  }); }
  const dossierTemplates = templates.filter(item => !item.deletedAt && !item.fields.sysSchema && item.fields.target === 'dossier');

  if (templateEditor) return <div className="records-workspace dossier-template-workspace">
    <Suspense fallback={<p role="status">{t('Opening editor…')}</p>}><RecordEditor key={templateEditor.key} kind="template" caseId={null} templateTarget="dossier" item={templateEditor.item}
      related={[]} templates={[]} evidence={[]} graphs={[]} theme={theme} registerSave={registerSave}
      onSaved={item => {
        setTemplates(entries => entries.some(entry => entry.id === item.id) ? entries.map(entry => entry.id === item.id ? item : entry) : [...entries, item]);
        setTemplateEditor(current => current ? { ...current, item } : null);
      }} onClose={() => setTemplateEditor(null)} onOpen={onOpen} onFileRefresh={async () => {}}
      bookmarked={false} bookmarkBusy={false} onBookmark={onBookmark} notice={notice} />
    </Suspense>
  </div>;

  const recordCard = (item: WorkspaceRecord, draggable = false) => <button key={item.id} className="record-card" onClick={() => pick(item.id)}
    draggable={draggable} onDragStart={draggable ? (event) => { event.dataTransfer.setData('application/x-cerera-hypothesis', item.id); event.dataTransfer.effectAllowed = 'move'; } : undefined}>
    <span className="record-card-type">{kind === 'hypothesis' ? statusLabel(labelOf(item)) : t(labelOf(item))}{item.favorite && <Star size={13} />}</span><strong>{item.title}</strong>
    {item.description && <p>{item.description}</p>}<span className="record-card-meta">{item.folder || dateLabel(item.updatedAt)} <ArrowUpRight size={14} /></span>
  </button>;

  const hypothesisCard = (item: WorkspaceRecord) => {
    const status = item.fields.status || 'Unverified';
    const refs = item.refs.filter(ref => liveIds.has(ref.id));
    return <button type="button" key={item.id} className="hypothesis-card" aria-pressed={selected === item.id} onClick={() => pick(item.id)}>
      <ClipboardList className="hypothesis-icon" size={16} strokeWidth={1.5} />
      <span className="hypothesis-card-body">
        <span className="hypothesis-id">{hypothesisNumbers.get(item.id)}{item.favorite && <Star size={12} />}</span>
        <strong>{item.title}</strong>
        <span className="hypothesis-evidence">{t("Supporting evidence: {0} · Contradictions: {1}", refs.filter(ref => ref.role === 'support').length, refs.filter(ref => ref.role === 'contradict').length)}</span>
        <span className="hypothesis-card-footer"><span className="hypothesis-status" data-status={status}>{statusLabel(status)}</span>
          {['Low', 'Medium', 'High'].includes(item.fields.confidence) && <span className="hypothesis-confidence">{t("Confidence: {0}", t(item.fields.confidence))}</span>}
        </span>
      </span>
    </button>;
  };

  return <div className="records-workspace">
    <div className="page-intro"><div><h1>{t(section.name)}</h1><p>{t(section.detail)}</p></div>
      <div className="record-action-row">
        {kind === 'source' && caseId && <button className="secondary" disabled={loading || Boolean(error)} onClick={() => setEvidenceLibrary(true)}><FolderClosed size={16} /> {t(" Evidence files")}</button>}
        {kind === 'dossier' && <button className="secondary" disabled={loading || Boolean(error)} onClick={() => editTemplate()}><Plus size={16} />{t('Create template')}</button>}
        <button className="primary" disabled={loading || Boolean(error)} onClick={() => showCreate()}><Plus size={16} /> {kind === 'hypothesis' ? t("Create a hypothesis") : <>{t(" New ")}{t(section.singular)}</>}</button></div></div>
    {loading && <p role="status" className="list-empty">{t("Loading records…")}</p>}
    {error && <div className="load-error"><ErrorMessage message={error} /><button className="secondary small" onClick={() => setReload((value) => value + 1)}>{t("Retry")}</button></div>}
    {kind === 'dossier' && !loading && !error && !trash && !current && !create && <>
    <section className="panel dossier-templates built-in-dossier-templates" aria-label={t('Dossier templates')}>
      <div className="panel-heading"><h2>{t('Dossier templates')}</h2></div>
      <div className="record-cards">{builtInDossierTemplates.map(template => <div className="dossier-template-card" key={template.id}>
        <strong>{t(template.title)}</strong><p>{t(template.description)}</p>
        <p className="dossier-template-workflow">{t(template.workflow)}</p>
        <ul>{template.sections.map(title => <li key={title}>{t(title)}</li>)}</ul>
        <div className="record-action-row"><button className="secondary small" onClick={() => useBuiltInDossier(template)}>{t('Use template')}<ArrowUpRight size={14}/></button></div>
      </div>)}</div>
    </section>
    <section className="panel dossier-templates" aria-label={t('My dossier templates')}>
      <div className="panel-heading"><h2>{t('My dossier templates')}</h2></div>
      {dossierTemplates.length ? <div className="record-cards">{dossierTemplates.map(template => <div className="dossier-template-card" key={template.id}>
        <strong>{template.title}</strong>{template.description && <p>{template.description}</p>}
        <div className="record-action-row"><button className="secondary small" onClick={() => showCreate(template)}>{t('Use template')}<ArrowUpRight size={14}/></button>
          <button className="icon-button" aria-label={t('Edit template {0}', template.title)} title={t('Edit template')} onClick={() => editTemplate(template)}><Pencil size={15}/></button></div>
      </div>)}</div> : <p className="dossier-templates-hint">{t('Create a template with your own headings, text and tables to reuse in new dossiers.')}</p>}
    </section></>}
    {!loading && !error && <div className={`records-body${current || create ? ' has-editor' : ''}`}>
      <section className="panel records-overview" aria-label={t("{0} list", t(section.name))}>
        <div className="records-filters">
          <label className="search-field"><Search size={15} /><input type="search" aria-label={t("Search {0}", section.name.toLowerCase())} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("Filter by name or details…")} /></label>
          <div className="record-action-row"><button className="icon-button" title={t("List view")} aria-label={t("List view")} aria-pressed={layout === 'list'} onClick={() => setLayout('list')}><List size={16} /></button>
            <button className="icon-button" title={kind === 'hypothesis' ? t("Board view") : t("Cards view")} aria-label={kind === 'hypothesis' ? t("Board view") : t("Cards view")} aria-pressed={layout === 'cards'} onClick={() => setLayout('cards')}><LayoutGrid size={16} /></button>
            <button className="icon-button" title={t("Favorites")} aria-label={t("Favorites")} aria-pressed={favorite} onClick={() => setFavorite(!favorite)}><Star size={16} /></button>
            <button className="icon-button" title={t("Record Trash")} aria-label={t("Record Trash")} aria-pressed={trash} onClick={() => void run(async () => { setTrash(!trash); setCategory(''); setFolder(''); setFavorite(false); close(); })}><Archive size={16} /></button></div>
        </div>
        <div className="records-sort record-action-row">
          {categories.length > 0 && <select aria-label={kind === 'hypothesis' ? t("Filter status") : t("Filter record type")} value={category} onChange={(event) => setCategory(event.target.value)}><option value="">{kind === 'hypothesis' ? t("All statuses") : t("All types")}</option>{categories.map((name) => <option key={name} value={name}>{kind === 'hypothesis' ? statusLabel(name) : t(name)}</option>)}</select>}
          {folders.length > 0 && <select aria-label={t("Filter folder")} value={folder} onChange={(event) => setFolder(event.target.value)}><option value="">{t("All folders")}</option>{folders.map((name) => <option key={name} value={name}>{name}</option>)}</select>}
          {folder && <button className="text-button" onClick={() => setRename(true)}>{t("Rename folder")}</button>}
          <select aria-label={t("Sort records")} value={sort} onChange={(event) => setSort(event.target.value)}><option value="recent">{t("Recently updated")}</option><option value="name">{t("By name")}</option></select>
        </div>
        <div className="records-content">
          {kind === 'template' && !trash && !query && !current && !create && <div className="template-starters"><h2>{t("Starter templates")}</h2><div className="record-cards">
            {builtInTemplates.map((template) => <button className="record-card" key={template.id} onClick={() => void run(async () => {
              const draft = defaultDraft('template');
              onSaved(await api.saveRecord(null, 'template', null, { ...draft, title: t(template.title), description: t(template.description ?? ''),
                fields: { ...draft.fields, target: template.target }, blocks: template.sections.flatMap((name) => [heading(t(name)), newBlock()]),
                ...(template.target === 'investigation' ? { description: template.sections.map((name) => `${name}\n`).join('\n') } : {}),
              })); notice('Template added to your library.');
            })}><span className="record-card-type">{t(template.target)}</span><strong>{t(template.title)}</strong><p>{template.sections.slice(0, 3).map(value=>t(value)).join(' · ')}</p><span className="record-card-meta">{t("Copy to library ")}<ArrowUpRight size={14} /></span></button>)}
          </div></div>}
          {matching.length === 0 ? <div className="records-empty"><Files size={25} strokeWidth={1.4} /><strong>{trash ? t("Trash is empty") : query || favorite || category || folder ? t("No matching records") : t("No {0} yet", section.singular === 'hypothesis' ? 'hypotheses' : `${section.singular}s`)}</strong></div>
            : kind === 'hypothesis' && (layout === 'list' || current || create) ? <div className="hypothesis-list">{matching.map(hypothesisCard)}</div>
            : layout === 'list' && !current && !create ? <div className="records-table-scroll"><table className="records-table"><thead><tr><th>{t("Name")}</th><th>{t("Type")}</th><th>{t("Description")}</th><th>{t("Sources")}</th><th>{t("Created")}</th><th>{t("Updated")}</th></tr></thead><tbody>
              {matching.map((item) => <tr key={item.id}><th><button type="button" onClick={() => pick(item.id)}>{item.title}{item.favorite && <Star size={12} />}</button></th><td>{t(labelOf(item))}</td><td>{item.description || '—'}</td><td>{item.refs.filter((ref) => sourceIds.has(ref.id)).length}</td><td>{dateLabel(item.createdAt)}</td><td>{dateLabel(item.updatedAt)}</td></tr>)}</tbody></table></div>
              : kind === 'hypothesis' && layout === 'cards' && !current && !create ? <div className="hypothesis-board">
                {hypothesisStatuses.filter((status) => !category || status === category).map((status) => <section className="hypothesis-column" key={status} onDragOver={(event) => {
                  if (event.dataTransfer.types.includes('application/x-cerera-hypothesis')) event.preventDefault();
                }} onDrop={(event) => {
                  event.preventDefault();
                  const id = event.dataTransfer.getData('application/x-cerera-hypothesis');
                  const item = all.find((entry) => entry.id === id);
                  if (item && !item.deletedAt && item.fields.status !== status) void run(async () => {
                    const updated = await api.saveRecord(caseId, kind, id, { ...item, fields: { ...item.fields, status } });
                    setItems((entries) => entries.map((entry) => entry.id === id ? updated : entry));
                  });
                }}><h2>{statusLabel(status)} <small>{matching.filter((item) => item.fields.status === status).length}</small></h2>
                  {matching.filter((item) => item.fields.status === status).map((item) => recordCard(item, !trash))}</section>)}
              </div> : <div className="record-cards">{matching.map((item) => recordCard(item))}</div>}
        </div>
      </section>
      {(create || current) && <Suspense fallback={<p role="status" className="list-empty">{t("Opening editor…")}</p>}><RecordEditor key={current?.id ?? `new-${kind}`} caseId={caseId} kind={kind} item={current}
        initialDraft={creationDraft}
        related={items} templates={templates} evidence={files} graphs={graphs} theme={theme} registerSave={registerSave} onSaved={onSaved} onClose={close}
        bookmarked={bookmarks.some((entry) => entry.caseId === caseId && entry.id === current?.id)} bookmarkBusy={bookmarkBusy} onBookmark={onBookmark}
        onFileRefresh={async () => { if (caseId) setFiles(await api.listEvidence(caseId)); }} onOpen={onOpen} notice={notice} /></Suspense>}
    </div>}
    {rename && <FolderNameDialog name={folder} onClose={() => setRename(false)} onSave={async (name) => {
      if (!await flush()) throw new Error('Save your changes before renaming the folder.');
      await api.renameRecordFolder(caseId, kind, folder, name);
      setFolder(name); setRename(false); close(); setReload((value) => value + 1); notice('Folder renamed.');
    }} />}
    {evidenceLibrary && caseId && <OrganizedList title={t("Evidence files")} onClose={() => setEvidenceLibrary(false)}
      items={[...files].sort((a, b) => a.name.localeCompare(b.name)).map((file) => ({ ...file, detail: `${Math.max(1, Math.round(file.size / 1024))} KB` }))}
      onEdit={async (id, details) => {
        const file = await api.organizeEvidence(caseId, id, details);
        setFiles((entries) => entries.map((entry) => entry.id === id ? file : entry));
      }}
      onRename={async (from, name) => {
        const changed = await api.renameEvidenceFolder(caseId, from, name);
        const byId = new Map(changed.map((item) => [item.id, item]));
        setFiles((entries) => entries.map((entry) => byId.get(entry.id) ?? entry));
      }}
      onOpen={async (id) => { if (await api.saveBoardFile(caseId, id)) notice('Evidence saved.'); }}
      onAdd={async () => { const imported = await api.chooseBoardFiles(caseId); if (imported.length) setFiles(await api.listEvidence(caseId)); }} />}
  </div>;
}
import { writingText } from './reportWritingModel';
