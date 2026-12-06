// Localized interface
import { t, useLanguage } from "../i18n";
import { useCallback, useEffect, useState } from 'react';
import { FolderClosed, Network, Plus } from 'lucide-react';
import { ReactFlowProvider } from '@xyflow/react';
import { api, dateLabel, errorText, type CaseItem, type Theme } from '../api';
import { CaseRows } from '../Cases';
import { OrganizedList } from '../Organization';
import { ErrorMessage } from '../ui';
import { GraphEditor } from './GraphEditor';
import { GraphNameDialog } from './dialogs';
import type { BoardTextStyle, ConnectionAppearance, GraphDocument, GraphSummary } from './model';
import type { RegisterGraphSave, SaveGraph } from './useGraphSave';
import type { WorkspaceRecord } from '../records/types';
import '@xyflow/react/dist/style.css';
import './graph.css';

export function GraphLanding({ cases, onOpen, onCases }: { cases: CaseItem[]; onOpen: (item: CaseItem) => void; onCases: () => void }) {
  useLanguage();
  return <><div className="page-intro"><div><h1>{t("Intelligence Graph")}</h1><p>{t("Choose an investigation to open its graphs.")}</p></div>
    <button className="secondary" onClick={onCases}><FolderClosed size={16} /> {t(" Browse investigations")}</button></div>
    <section className="panel"><div className="panel-heading"><div className="panel-title"><Network size={17} /><h2>{t("Investigations")}</h2></div></div>
      <CaseRows items={cases} onSelect={onOpen} empty={t("Create an investigation to add its first graph.")} /></section></>;
}

export function GraphWorkspace({ item, theme, canvasTextStyle, onTextStyle, canvasConnectionStyle, onConnectionStyle, registerSave, flush, notify, focused, onFocusMode, target, onOpenRecord }: {
  item: CaseItem; theme: Theme; registerSave: RegisterGraphSave; flush: SaveGraph;
  canvasTextStyle?: BoardTextStyle; onTextStyle: (style: BoardTextStyle) => void;
  canvasConnectionStyle?: ConnectionAppearance; onConnectionStyle: (style: ConnectionAppearance) => void;
  notify: (message: string, error?: boolean) => void;
  focused: boolean; onFocusMode: () => void;
  target: string | null; onOpenRecord: (item: WorkspaceRecord) => void;
}) {
  useLanguage();
  const [graphs, setGraphs] = useState<GraphSummary[]>([]);
  const [document, setDocument] = useState<GraphDocument | null>(null);
  const [records, setRecords] = useState<WorkspaceRecord[]>([]);
  const [creating, setCreating] = useState(false);
  const [library, setLibrary] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, retry] = useState(0);

  useEffect(() => {
    let current = true;
    async function load() {
      try {
        const listing = api.listGraphs(item.id);
        const initialGraph = listing.then(list => {
          const requested = list.find((graph) => graph.id === target) ?? list[0];
          return requested ? api.getGraph(item.id, requested.id) : null;
        });
        // Board links use entities and sources. Reports can be large and are not needed here.
        const linkedRecords = Promise.all([api.listRecords(item.id, 'entity'), api.listRecords(item.id, 'source')]).then(groups => groups.flat());
        const [list, entries, initial] = await Promise.all([listing, linkedRecords, initialGraph]);
        if (current) { setGraphs(list); setDocument(initial); setRecords(entries); }
      } catch (failure) { if (current) setError(errorText(failure)); }
      finally { if (current) setLoading(false); }
    }
    void load();
    return () => { current = false; };
  }, [item.id, attempt, target]);

  const onSaved = useCallback((graph: GraphSummary) => {
    setGraphs((list) => list.some((entry) => entry.id === graph.id) ? list.map((entry) => entry.id === graph.id ? graph : entry) : [...list, graph]);
  }, []);

  async function switchGraph(id: string) {
    if (id === document?.id) return true;
    if (loading) return false;
    setLoading(true);
    try {
      const next = await api.getGraph(item.id, id);
      if (!await flush()) return false;
      setDocument(next);
      return true;
    }
    catch (failure) { notify(errorText(failure), true); return false; }
    finally { setLoading(false); }
  }

  const boardControls = <div className="graph-workspace-actions" aria-label={t("Graphs in this investigation")}>
        {graphs.length > 0 && <select className="graph-select" aria-label={t("Choose graph")} disabled={loading} value={document?.id ?? ''} onChange={(event) => void switchGraph(event.target.value)}>
          {graphs.map((graph) => <option value={graph.id} key={graph.id}>{graph.favorite ? '★ ' : ''}{graph.title}</option>)}
        </select>}
        {graphs.length > 0 && <button className="icon-button" disabled={loading} title={t("Manage graphs")} aria-label={t("Manage graphs")} onClick={() => setLibrary(true)}><FolderClosed size={16} /></button>}
        <button className="secondary small" disabled={loading} onClick={() => setCreating(true)}><Plus size={15} /> {t(" New graph")}</button>
      </div>;

  return <div className="graph-workspace">
    {!document && <section className="graph-workspace-header" aria-label={t("Graphs in this investigation")}>
      <div className="panel-title"><Network size={17} /><strong>{t("Intelligence Graph")}</strong></div>{boardControls}
    </section>}
    {error && <div className="load-error"><ErrorMessage message={error} /><button className="secondary small" onClick={() => {
      setError(''); setLoading(true); retry((value) => value + 1);
    }}>{t("Retry")}</button></div>}
    {document && <ReactFlowProvider key={document.id}>
      <GraphEditor caseId={item.id} caseTitle={item.title} graph={document} theme={theme} registerSave={registerSave} onSaved={onSaved} onNotice={notify}
        canvasTextStyle={canvasTextStyle} onTextStyle={onTextStyle}
        canvasConnectionStyle={canvasConnectionStyle} onConnectionStyle={onConnectionStyle}
        boardControls={boardControls} focused={focused} onFocusMode={onFocusMode} records={records} onOpenRecord={onOpenRecord} />
    </ReactFlowProvider>}
    {!document && loading && <p className="graph-loading" role="status">{t("Loading graphs…")}</p>}
    {!document && !loading && !error && <div className="panel graph-workspace-empty"><Network size={28} strokeWidth={1.35} /><h2>{t("No graphs yet")}</h2>
      <p>{t("Create a graph to map the connections in ")}{item.title}.</p><button className="primary" onClick={() => setCreating(true)}><Plus size={16} /> {t(" Create first graph")}</button></div>}
    {creating && <GraphNameDialog onClose={() => setCreating(false)} onSubmit={async (title) => {
      if (!await flush()) throw new Error('Save the current graph before creating a new one.');
      const graph = await api.createGraph(item.id, title);
      onSaved(graph);
      setDocument(graph);
      setCreating(false);
    }} />}
    {library && <OrganizedList title={t("Graphs")} onClose={() => setLibrary(false)}
      items={[...graphs].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((graph) => ({ ...graph, name: graph.title, detail: dateLabel(graph.updatedAt) }))}
      onEdit={async (id, details) => { if (!await flush()) throw new Error('Save the current graph before organizing it.'); onSaved(await api.organizeGraph(item.id, id, details)); }}
      onRename={async (from, name) => { (await api.renameGraphFolder(item.id, from, name)).forEach(onSaved); }}
      onOpen={async (id) => { if (await switchGraph(id)) setLibrary(false); }} />}
  </div>;
}
