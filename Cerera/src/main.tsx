// Localized interface
import { t, useLanguage } from "./i18n";
import { setLanguage, LanguageSelect } from './i18n';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Archive, Bookmark, FileText, HardDrive, X } from 'lucide-react';
import { api, appVersion, errorText, type CaseEdit, type CaseItem, type DashboardData, type Point, type Preferences, type Profile, type ReportBookmark, type Theme, type ThemePreference } from './api';
import { useSystemTheme } from './theme';
import { Auth } from './Auth';
import { Wordmark } from './Wordmark';
import { CaseEditor, DeleteCaseDialog } from './CaseDialogs';
import { Cases, CaseRows } from './Cases';
import { Dashboard } from './Dashboard';
import type { SaveGraph } from './graph/useGraphSave';
import { Settings } from './Settings';
import { GeminiWorkspace } from './GeminiWorkspace';
import { Sidebar, type Route } from './Sidebar';
import { isLibraryKind, isRecordKind, sections, type SearchResult, type WorkspaceRecord } from './records/types';
import { WorkspaceSearch } from './records/WorkspaceSearch';
import { Breadcrumb, ErrorMessage, ThemeButton } from './ui';
import './styles.css';

const GraphLanding = lazy(() => import('./graph/GraphWorkspace').then((module) => ({ default: module.GraphLanding })));
const GraphWorkspace = lazy(() => import('./graph/GraphWorkspace').then((module) => ({ default: module.GraphWorkspace })));
const RecordsWorkspace = lazy(() => import('./records/RecordsWorkspace').then((module) => ({ default: module.RecordsWorkspace })));
const RecordLanding = lazy(() => import('./records/RecordsWorkspace').then((module) => ({ default: module.RecordLanding })));
const Systematisation = lazy(() => import('./systematisation/Systematisation').then((module) => ({ default: module.Systematisation })));
import './records/records.css';

const routeTitle = { investigations: 'Investigations', dashboard: 'Dashboard', graphs: 'Intelligence Graph', trash: 'Trash', settings: 'Settings', systematisation: 'Systematisation', gemini: 'Gemini assistant' };
type Modal = { kind: 'search' } | { kind: 'edit'; item?: CaseItem; parent?: CaseItem } | { kind: 'delete'; item: CaseItem };

function App() {
  const language=useLanguage();
  const [loading, setLoading] = useState(Boolean(api));
  const [profile, setProfile] = useState<Profile | null>(null);
  const [bootError, setBootError] = useState('');
  const [loginTheme, setLoginTheme] = useState<ThemePreference>(() => {
    const stored = localStorage.getItem('cerera-login-theme-v2');
    return stored === 'dark' || stored === 'light' ? stored : 'system';
  });
  const systemTheme = useSystemTheme();
  const themePreference = profile?.preferences.theme ?? loginTheme;
  const theme = themePreference === 'system' ? systemTheme : themePreference;
  useEffect(()=>{if(profile)setLanguage(profile.preferences.language??'en');},[profile?.username,profile?.preferences.language]);
  useEffect(()=>{document.documentElement.lang=language;if(api)void api.windowLanguage(language).catch(()=>{});},[language]);

  useEffect(() => {
    if (!api) return;
    api.resume().then(setProfile).catch((failure) => setBootError(errorText(failure))).finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    if (api) void api.windowTheme(themePreference).catch(() => {});
  }, [theme, themePreference]);
  useEffect(() => {
    document.documentElement.dataset.motion = profile?.preferences.reducedMotion ? 'reduced' : 'normal';
  }, [profile]);

  if (!api) return <main className="launch-state"><Wordmark /><p>{t("Start Cerera from the desktop application.")}</p></main>;
  if (loading) return <main className="launch-state"><Wordmark /><p role="status">{t("Opening local workspace…")}</p></main>;
  if (profile) return <Workspace profile={profile} theme={theme} onProfile={setProfile} onSignOut={() => { setBootError(''); setProfile(null); }} />;
  return <Auth theme={theme} themePreference={loginTheme} initialError={bootError} onProfile={setProfile} onTheme={() => {
    const next = theme === 'light' ? 'dark' : 'light';
    setLoginTheme(next);
    localStorage.setItem('cerera-login-theme-v2', next);
  }} />;
}

function Workspace({ profile, theme, onProfile, onSignOut }: { profile: Profile; theme: Theme; onProfile: (profile: Profile) => void; onSignOut: () => void }) {
  useLanguage();
  const [route, setRoute] = useState<Route>('investigations');
  const [items, setItems] = useState<CaseItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [target, setTarget] = useState<{ id: string } | null>(null);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [modal, setModal] = useState<Modal | null>(null);
  const [mapVersion, setMapVersion] = useState(0);
  const [notice, setNotice] = useState<{ message: string; error: boolean } | null>(() => profile.notice ? { message: profile.notice, error: false } : null);
  const [bookmarks, setBookmarks] = useState<ReportBookmark[]>([]);
  const [bookmarkBusy, setBookmarkBusy] = useState(true);
  const cases = useMemo(() => {
    const byId = new Map(items.map(item => [item.id, item]));
    return items.filter(item => {
      const seen = new Set<string>();
      for (let current: CaseItem | undefined = item; current; current = current.parentId ? byId.get(current.parentId) : undefined) {
        if (current.deletedAt || seen.has(current.id)) return false;
        seen.add(current.id);
        if (current.parentId && !byId.has(current.parentId)) return false;
      }
      return true;
    });
  }, [items]);
  const selected = cases.find((item) => item.id === selectedId) ?? null;
  const { compact } = profile.preferences;
  const [boardFocus, setBoardFocus] = useState(false);
  const focusedBoard = boardFocus && route === 'graphs' && Boolean(dashboard);
  const graphSave = useRef<SaveGraph | null>(null);
  const registerSave = useCallback((save: SaveGraph) => {
    graphSave.current = save;
    return () => { if (graphSave.current === save) graphSave.current = null; };
  }, []);
  const flushGraph: SaveGraph = useCallback(async (options) => graphSave.current ? graphSave.current(options) : true, []);
  useEffect(() => api.onPrepareClose((confirmReportSave) => flushGraph({ confirmReportSave, closingWindow: true })), [flushGraph]);

  const loadCases = useCallback(async () => {
    try { setItems(await api.listCases()); setLoadError(''); }
    catch (failure) { setLoadError(errorText(failure)); }
    finally { setLoaded(true); }
  }, []);
  useEffect(() => { void loadCases(); }, [loadCases]);
  useEffect(() => {
    let current = true;
    void api.listReportBookmarks().then((entries) => { if (current) setBookmarks(entries); })
      .catch((error) => { if (current) setNotice({ message: errorText(error), error: true }); })
      .finally(() => { if (current) setBookmarkBusy(false); });
    return () => { current = false; };
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), notice.error ? 7500 : 3500);
    return () => window.clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (!document.querySelector('dialog[open]')) setModal({ kind: 'search' });
      }
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  const notify = (message: string, error = false) => setNotice({ message, error });
  const report = (failure: unknown) => notify(errorText(failure), true);
  const present = (item: CaseItem) => setItems((previous) => previous.some((old) => old.id === item.id)
    ? previous.map((old) => old.id === item.id ? item : old) : [...previous, item]);
  const preferences = (changes: Partial<Preferences>) => { void api.preferences(changes).then(onProfile).catch(report); };

  async function navigate(next: Route) {
    if (next === route || !await flushGraph()) return;
    if (next === 'dashboard' && dashboard) {
      const updated = await api.caseDashboard(dashboard.item.id);
      if (!await flushGraph()) return;
      setDashboard(updated);
    }
    if (next !== 'graphs') setBoardFocus(false);
    setTarget(null);
    setRoute(next);
  }

  const go = (next: Route) => { void navigate(next).catch(report); };

  async function openCase(item: CaseItem, next: Route = 'dashboard', focus: string | null = null, flushed = false) {
    const nextDashboard = await api.caseDashboard(item.id);
    if (!flushed && !await flushGraph({ confirmReportSave: api.confirmReportSave })) return;
    present(await api.changeCase(item.id, 'open'));
    setDashboard(nextDashboard);
    setSelectedId(item.id);
    setModal(null);
    if (next !== 'graphs') setBoardFocus(false);
    setTarget(focus ? { id: focus } : null);
    setRoute(next);
  }

  async function openSearch(entry: SearchResult, fromBookmark = false) {
    if (!await flushGraph(fromBookmark ? { confirmReportSave: api.confirmReportSave } : undefined)) {
      if (fromBookmark) return;
      throw new Error('Save your changes before opening another record.');
    }
    const record = entry.kind === 'dossier' ? await api.getRecord(entry.caseId, entry.id) : null;
    const next = record?.fields.sysTemplate ? 'systematisation' : entry.kind === 'case' ? 'dashboard' : entry.kind === 'graph' ? 'graphs' : entry.kind;
    if (entry.caseId) {
      const item = cases.find((value) => value.id === entry.caseId);
      if (!item) throw new Error('This investigation is no longer available.');
      if (entry.kind === 'case' || dashboard?.item.id !== item.id) await openCase(item, next, entry.id, true);
      else { setRoute(next); setTarget({ id: entry.id }); setModal(null); if (next !== 'graphs') setBoardFocus(false); }
    } else {
      setRoute(next); setTarget({ id: entry.id }); setModal(null); setBoardFocus(false);
    }
  }

  function openRecord(entry: WorkspaceRecord) {
    void openSearch({ ...entry, caseTitle: '' }).catch(report);
  }

  function updateBookmark(caseId: string, id: string, enabled: boolean) {
    setBookmarkBusy(true);
    void api.setReportBookmark(caseId, id, enabled).then(setBookmarks).catch(report).finally(() => setBookmarkBusy(false));
  }

  async function openBookmark(bookmark: ReportBookmark) {
    setBookmarkBusy(true);
    try {
      if (!cases.some((item) => item.id === bookmark.caseId)) throw new Error('Расследование из закладки недоступно.');
      const entry = await api.getRecord(bookmark.caseId, bookmark.id);
      if (entry.deletedAt || entry.kind !== 'report') throw new Error('Отчёт из закладки недоступен.');
      await openSearch({ ...entry, caseTitle: '' }, true);
    } catch (failure) { report(failure); }
    finally { setBookmarkBusy(false); }
  }

  const updateBookmarkTitle = useCallback((item: WorkspaceRecord) => {
    setBookmarks((entries) => entries.some((entry) => entry.id === item.id && entry.caseId === item.caseId && entry.title !== item.title)
      ? entries.map((entry) => entry.id === item.id && entry.caseId === item.caseId ? { ...entry, title: item.title } : entry) : entries);
  }, []);

  async function saveCase(draft: CaseEdit, item?: CaseItem, parent?: CaseItem) {
    const saved = item ? await api.changeCase(item.id, 'edit', draft) : await api.createCase({ ...draft, parentId: parent?.id ?? null });
    present(saved);
    setSelectedId(saved.id);
    setModal(null);
    if (!item) {
      setMapVersion((version) => version + 1);
      if (parent) await openCase(parent);
      else setRoute('investigations');
    }
    notify(item ? 'Case details saved.' : 'Investigation created.');
    if (dashboard?.item.id === saved.id) {
      setDashboard({ ...dashboard, item: saved });
      try { setDashboard(await api.caseDashboard(saved.id)); }
      catch (failure) { report(failure); }
    }
  }

  async function changeCase(item: CaseItem, operation: 'duplicate' | 'delete' | 'restore') {
    const changed = await api.changeCase(item.id, operation);
    present(changed);
    await loadCases();
    if (operation === 'delete') {
      if (dashboard?.item.id === item.id) setDashboard(null);
      setSelectedId(null);
      setModal(null);
      notify('Investigation moved to Trash.');
    } else if (operation === 'duplicate') {
      setMapVersion((version) => version + 1);
      setSelectedId(changed.id);
      notify('Investigation duplicated.');
    } else {
      notify('Investigation restored.');
    }
  }

  async function moveCases(positions: (Point & { id: string })[]) {
    try {
      const moved = new Map((await api.moveCases(positions)).map(item => [item.id, item]));
      setItems(previous => previous.map(item => { const point = moved.get(item.id); return point ? { ...item, x: point.x, y: point.y } : item; }));
    } catch (failure) { report(failure); throw failure; }
  }

  function importInvestigation() {
    void flushGraph().then(ready => ready ? api.loadCaseArchive() : null).then((item) => {
      if (!item) return;
      void loadCases(); present(item); setSelectedId(item.id); setMapVersion((version) => version + 1); notify('Investigation imported.');
    }).catch(report);
  }

  function exportInvestigation(item: CaseItem) {
    void api.saveCaseArchive(item.id).then((saved) => { if (saved) notify('Investigation exported.'); }).catch(report);
  }

  const recordRoute = isRecordKind(route) ? route : null;
  const recordCase = recordRoute && !isLibraryKind(recordRoute) ? dashboard?.item.id : null;
  const caseContext = route === 'dashboard' || route === 'graphs' || route === 'systematisation' || Boolean(recordCase);

  const renderCases = (parent?: CaseItem) => <Cases key={`${mapVersion}:${parent?.id ?? "root"}`} parent={parent} items={cases.filter(item => (item.parentId ?? null) === (parent?.id ?? null))} selected={selected} onSelect={(item) => setSelectedId(item?.id ?? null)}
          onMoveMany={moveCases} registerSave={registerSave} reducedMotion={profile.preferences.reducedMotion} caseView={profile.preferences.caseView}
          onOpen={(item) => void openCase(item).catch(report)} onCreate={() => { void flushGraph().then(ready => { if (ready) setModal({ kind: 'edit', parent }); }).catch(report); }} onEdit={(item) => setModal({ kind: 'edit', item })}
          onCreateSubcase={item => { void flushGraph().then(ready => { if (ready) setModal({ kind: 'edit', parent: item }); }).catch(report); }}
          onDuplicate={(item) => void changeCase(item, 'duplicate').catch(report)} onDelete={(item) => setModal({ kind: 'delete', item })}
          onImport={importInvestigation} onExport={exportInvestigation} onRenameFolder={async (from, to) => {
            const items = await api.renameCaseFolder(from, to);
            items.forEach(present);
            const changed = items.find((item) => item.id === dashboard?.item.id);
            if (dashboard && changed) setDashboard({ ...dashboard, item: changed });
            notify('Folder renamed.');
          }} />;

  return <div className={`app-shell${compact ? ' is-compact' : ''}${focusedBoard ? ' board-focused' : ''}`}>
    <Sidebar username={profile.username} route={route} compact={compact} cases={cases} activeCaseId={caseContext ? dashboard?.item.id : undefined}
      onHome={() => { void flushGraph({ confirmReportSave: api.confirmReportSave, preserveDraft: true }).then(ready => { if (ready) go('investigations'); }).catch(report); }}
      onRoute={go} onCompact={() => preferences({ compact: !compact })} onSearch={() => setModal({ kind: 'search' })}
      onCreate={() => { void flushGraph({ confirmReportSave: api.confirmReportSave }).then((ready) => { if (ready) setModal({ kind: 'edit' }); }).catch(report); }}
      onOpen={(item) => void openCase(item).catch(report)} />
    <div className="workspace">
      <div className="workspace-chrome"><header className="topbar">
        <Breadcrumb label={isRecordKind(route) ? t(sections[route].name) : t(routeTitle[route])} caseTitle={caseContext ? dashboard?.item.title : undefined} onCases={() => go('investigations')} />
        <div className="topbar-actions">
          <LanguageSelect onChange={language=>preferences({language})}/>
          <ThemeButton theme={theme} onToggle={() => preferences({ theme: theme === 'light' ? 'dark' : 'light' })} />
        </div>
      </header>
      {bookmarks.length > 0 && <nav className="bookmark-bar" aria-label={t("Закладки отчётов")}>
        <span className="bookmark-bar-label"><Bookmark size={14} /> {t(" Закладки")}</span>
        <div className="bookmark-items">
          {bookmarks.map((bookmark) => {
            const caseTitle = cases.find((item) => item.id === bookmark.caseId)?.title;
            return <div className="bookmark-item" key={bookmark.id}>
              <button type="button" className="bookmark-open" title={caseTitle ? `${bookmark.title} · ${caseTitle}` : bookmark.title}
                disabled={bookmarkBusy || !loaded} onClick={() => void openBookmark(bookmark)}><FileText size={13} /><span>{bookmark.title}</span></button>
              <button type="button" className="bookmark-remove" aria-label={t("Удалить закладку «{0}»", bookmark.title)} title={t("Удалить закладку")}
                disabled={bookmarkBusy} onClick={() => updateBookmark(bookmark.caseId, bookmark.id, false)}><X size={13} /></button>
            </div>;
          })}
        </div>
      </nav>}</div>
      <main className={`workspace-content${route === 'graphs' && dashboard ? ' graph-route' : ''}${route === 'investigations' ? ' cases-route' : ''}`} id="workspace-main">
        <GeminiWorkspace visible={route === 'gemini'} caseId={dashboard?.item.id ?? null} caseTitle={dashboard?.item.title} onChanged={async () => {
          await loadCases();
          setBookmarks(await api.listReportBookmarks());
          setMapVersion(version => version + 1);
          if (dashboard) {
            const current = (await api.listCases()).find(item => item.id === dashboard.item.id && !item.deletedAt);
            setDashboard(current ? await api.caseDashboard(current.id) : null);
          }
        }} />
        {loadError && <div className="load-error"><ErrorMessage message={loadError} /><button className="secondary small" onClick={() => void loadCases()}>{t("Retry")}</button></div>}
        {route === 'investigations' && loaded && !loadError && renderCases()}
        {route === 'investigations' && !loaded && <p role="status">{t("Loading investigations…")}</p>}
        {route === 'dashboard' && <Dashboard data={dashboard} cases={cases} onCases={() => go('investigations')} onOpen={(item) => void openCase(item).catch(report)}
          onEdit={(item) => setModal({ kind: 'edit', item })} onGraphs={() => go('graphs')} onSection={go} onExport={exportInvestigation} subcases={dashboard ? renderCases(dashboard.item) : undefined} />}
        {route === 'graphs' && <Suspense fallback={<p role="status">{t("Opening graph editor…")}</p>}>
          {dashboard ? <GraphWorkspace key={dashboard.item.id} item={dashboard.item} theme={theme} registerSave={registerSave} flush={flushGraph} notify={notify}
            canvasTextStyle={profile.preferences.canvasTextStyle} onTextStyle={canvasTextStyle => preferences({ canvasTextStyle })}
            canvasConnectionStyle={profile.preferences.canvasConnectionStyle} onConnectionStyle={canvasConnectionStyle => preferences({ canvasConnectionStyle })}
            focused={focusedBoard} target={target?.id ?? null} onFocusMode={() => setBoardFocus((value) => !value)} onOpenRecord={openRecord} />
            : <GraphLanding cases={cases} onCases={() => go('investigations')} onOpen={(item) => void openCase(item, 'graphs').catch(report)} />}
        </Suspense>}
        {route === 'systematisation' && <Suspense fallback={<p role="status">{t("Opening Systematisation…")}</p>}><Systematisation key={dashboard?.item.id ?? 'landing'} caseItem={dashboard?.item ?? null} cases={cases}
          onChoose={item => void openCase(item, 'systematisation').catch(report)} target={target?.id ?? null} registerSave={registerSave} notice={notify} onOpenReport={openRecord} /></Suspense>}
        {recordRoute && <Suspense fallback={<p role="status">{t("Opening section…")}</p>}>
          {recordCase || isLibraryKind(recordRoute) ? <RecordsWorkspace key={`${recordCase ?? 'library'}:${recordRoute}`} kind={recordRoute} caseId={recordCase ?? null} target={target}
            theme={theme} registerSave={registerSave} flush={flushGraph} onOpen={openRecord} notice={notify} onRecordSaved={updateBookmarkTitle}
            bookmarks={bookmarks} bookmarkBusy={bookmarkBusy} onBookmark={(item, enabled) => { if (item.caseId) updateBookmark(item.caseId, item.id, enabled); }} />
            : <RecordLanding kind={recordRoute} cases={cases} onChoose={(item) => void openCase(item, recordRoute).catch(report)} />}
        </Suspense>}
        {route === 'trash' && <><div className="page-intro"><div><h1>{t("Trash")}</h1><p>{t("Restore investigations to put them back on the map.")}</p></div></div>
          <section className="panel"><div className="panel-heading"><div className="panel-title"><Archive size={17} /><h2>{t("Deleted investigations")}</h2></div></div>
            <CaseRows items={items.filter((item) => item.deletedAt).sort((a, b) => b.deletedAt!.localeCompare(a.deletedAt!))} empty={t("Trash is empty.")} restore={(item) => void changeCase(item, 'restore').catch(report)} />
          </section></>}
        {route === 'settings' && <Settings profile={profile} onPreferences={preferences} onSignOut={() => { void api.signOut().then(onSignOut).catch(report); }} notify={notify} onRestore={loadCases} />}
      </main>
      <footer className="workspace-footer"><span><HardDrive size={13} /> {t(" Local workspace")}</span><span>{t("Cerera ")}v{appVersion}</span></footer>
    </div>
    {modal?.kind === 'search' && <WorkspaceSearch items={cases} caseId={dashboard?.item.id} onOpen={openSearch} onClose={() => setModal(null)} />}
    {modal?.kind === 'edit' && <CaseEditor item={modal.item} parent={modal.parent} onSave={(draft) => saveCase(draft, modal.item, modal.parent)} onClose={() => setModal(null)} />}
    {modal?.kind === 'delete' && <DeleteCaseDialog item={modal.item} onDelete={() => changeCase(modal.item, 'delete')} onClose={() => setModal(null)} />}
    {notice && <div className={`toast${notice.error ? ' toast-error' : ''}`} role={notice.error ? 'alert' : 'status'}>{t(notice.message)}</div>}
  </div>;
}

createRoot(document.getElementById('root')!).render(<App />);
