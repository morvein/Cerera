// Localized interface
import { t, useLanguage } from "./i18n";
import { useState } from 'react';
import { ArrowDownUp, ArrowUpRight, Archive, CircleCheck, CircleDot, ClipboardList, Copy, Download, FolderClosed, FolderOpen, Info, List, Pencil, Plus, Search, Star, Trash2, Upload, X } from 'lucide-react';
import { caseMatches, dateLabel, statusName, type CaseItem, type CaseStatus, type CaseView, type Point } from './api';
import { CaseMap } from './CaseMap';
import { FolderNameDialog } from './Organization';
import { Status } from './ui';
import type { RegisterGraphSave } from './graph/useGraphSave';

type Filter = 'all' | CaseStatus;
const filters = [
  { id: 'all', label: 'All investigations', icon: FolderClosed },
  { id: 'active', label: 'Active', icon: CircleDot },
  { id: 'completed', label: 'Completed', icon: CircleCheck },
  { id: 'archived', label: 'Archived', icon: Archive },
] as const;

export function CaseRows({ items, onSelect, empty = 'No investigations yet.', restore }: {
  items: CaseItem[]; onSelect?: (item: CaseItem) => void; empty?: string; restore?: (item: CaseItem) => void;
}) {
  useLanguage();
  if (!items.length) return <p className="list-empty">{t(empty)}</p>;
  return <ul className="case-rows">
    {items.map((item) => <li key={item.id}>
      {restore ? <><div className="row-info"><FolderClosed size={16} /><span><strong>{item.title}</strong><small>{t("Deleted ")}{dateLabel(item.deletedAt)}</small></span></div>
        <button className="secondary small" onClick={() => restore(item)}>{t("Restore")}</button></>
        : <button className="case-row" onClick={() => onSelect?.(item)}>{item.favorite ? <Star size={16} /> : <FolderClosed size={16} />}<span><strong>{item.title}</strong><small>{t(statusName[item.status])} · {item.folder || dateLabel(item.lastOpenedAt ?? item.createdAt)}</small></span><ArrowUpRight className="row-arrow" size={14} /></button>}
    </li>)}
  </ul>;
}

type CaseActions = {
  onCreate: () => void; onOpen: (item: CaseItem) => void; onEdit: (item: CaseItem) => void;
  onDuplicate: (item: CaseItem) => void; onDelete: (item: CaseItem) => void;
  onImport: () => void; onExport: (item: CaseItem) => void;
  onRenameFolder: (from: string, to: string) => Promise<void>;
  onCreateSubcase: (item: CaseItem) => void;
};

export function Cases({ items, selected, onSelect, onMoveMany, registerSave, reducedMotion, caseView = 'bubbles', parent, ...actions }: CaseActions & {
  items: CaseItem[]; selected: CaseItem | null; onSelect: (item: CaseItem | null) => void;
  onMoveMany: (positions: (Point & { id: string })[]) => Promise<void>; registerSave: RegisterGraphSave; reducedMotion: boolean;
  parent?: CaseItem; caseView?: CaseView;
}) {
  useLanguage();
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('recent');
  const [folder, setFolder] = useState('');
  const [favorites, setFavorites] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [showList, setShowList] = useState(false);
  const folders = [...new Set(items.flatMap((item) => item.folder ? [item.folder] : []))].sort();
  const activeFolder = folders.includes(folder) ? folder : '';
  const shown = items.filter((item) => (filter === 'all' || item.status === filter) && caseMatches(item, query)
    && (!activeFolder || item.folder === activeFolder) && (!favorites || item.favorite));
  const selectedItem = shown.find((item) => item.id === selected?.id);
  const ordered = [...shown].sort((a, b) => sort === 'name'
    ? a.title.localeCompare(b.title, undefined, { numeric: true })
    : sort === 'newest' ? b.createdAt.localeCompare(a.createdAt)
      : (b.lastOpenedAt ?? b.updatedAt).localeCompare(a.lastOpenedAt ?? a.updatedAt));
  const listView = caseView === 'list';
  const caseFilters = <>
    <label className="search-field"><Search size={13} /><input type="search" aria-label={listView ? t("Filter cases") : t("Filter map cases")} placeholder={t("Find a case…")} value={query} onChange={event => setQuery(event.target.value)} /></label>
    <label>{t("Status")}<select aria-label={t("Map case status")} value={filter} onChange={event => { setFilter(event.target.value as Filter); onSelect(null); }}>
      {filters.map(({ id, label }) => <option key={id} value={id}>{t(label)} ({id === 'all' ? items.length : items.filter(item => item.status === id).length})</option>)}
    </select></label>
    <label>{t("Folder")}<select aria-label={t("Map case folder")} value={activeFolder} onChange={event => { setFolder(event.target.value); onSelect(null); }}><option value="">{t("All folders")}</option>{folders.map(name => <option key={name} value={name}>{name}</option>)}</select></label>
    <label className="map-check"><input type="checkbox" checked={favorites} onChange={event => setFavorites(event.target.checked)} /> {t(" Favorites only")}</label>
    <button type="button" onClick={() => { setFilter('all'); setQuery(''); setFolder(''); setFavorites(false); }}>{t("Clear filters")}</button>
  </>;

  return <div className="cases-page">
    <div className="page-intro">
      <div>{parent ? <h2>{t("Subcases")}</h2> : <h1>{t("Investigations")}</h1>}<p>{parent ? t("Separate lines of investigation inside this case.") : t("Your cases, in one place.")}</p></div>
      <div className="case-page-actions">{!listView && <button className="secondary" aria-pressed={showList} onClick={() => { setShowList(!showList); onSelect(null); }}><List size={16} /> {t(" Case list")}</button>}
        {!parent && <button className="secondary" onClick={actions.onImport}><Upload size={16} /> {t(" Import case")}</button>}
        <button className="primary" onClick={actions.onCreate}><Plus size={17} /> {parent ? t("Create subcase") : t(" New investigation")}</button></div>
    </div>
    <div className={`work-grid cases-graph-layout${listView ? ' cases-list-layout' : ''}`}>
      {listView ? <section className="case-directory" aria-label={t("Case list")}>
        <div className="case-directory-tools">
          {caseFilters}
          <label className="sort-field"><ArrowDownUp size={14} /><select value={sort} aria-label={t("Sort cases")} onChange={event => setSort(event.target.value)}>
            <option value="recent">{t("Recent activity")}</option><option value="newest">{t("Newest first")}</option><option value="name">{t("Name")}</option>
          </select></label>
          {activeFolder && <button className="text-button" onClick={() => setRenaming(true)}>{t("Rename folder")}</button>}
        </div>
        <div className="case-directory-content">
          {ordered.length > 0 ? <ul className="case-directory-rows">
            {ordered.map(item => <li key={item.id} className={selectedItem?.id === item.id ? 'is-selected' : undefined}>
              <button className="case-directory-open" onClick={() => actions.onOpen(item)}>
                <span className={`case-directory-icon directory-icon-${item.status}`}>{item.favorite ? <Star size={17} /> : <FolderClosed size={17} />}</span>
                <span className="case-directory-title"><strong>{item.title}</strong><small>{item.folder || item.description || t("Investigation")}</small></span>
                <time dateTime={item.updatedAt} title={`${t("Last modified")}: ${dateLabel(item.updatedAt)}`}>{dateLabel(item.updatedAt)}</time>
                <Status status={item.status} />
              </button>
              <button className="icon-button case-directory-details" aria-label={t("Case details: {0}", item.title)} title={t("Case details")} aria-pressed={selectedItem?.id === item.id} onClick={() => onSelect(selectedItem?.id === item.id ? null : item)}><Info size={16} /></button>
            </li>)}
          </ul> : !items.length ? <div className="list-start"><FolderClosed size={24} strokeWidth={1.5} /><strong>{t("No investigations yet")}</strong><p>{t("New cases will appear here.")}</p><button className="secondary" onClick={actions.onCreate}><Plus size={16} /> {parent ? t("Create subcase") : t("New investigation")}</button></div>
            : <p className="list-empty">{t("No cases match your filters.")}</p>}
        </div>
      </section> : <CaseMap items={items} visibleIds={new Set(shown.map(item => item.id))} selectedId={selectedItem?.id ?? null} onSelect={onSelect} onOpen={actions.onOpen}
        onMoveMany={onMoveMany} onCreate={actions.onCreate} registerSave={registerSave} reducedMotion={reducedMotion} subcases={Boolean(parent)}
        filtered={filter !== 'all' || Boolean(query.trim() || activeFolder) || favorites}
        filters={caseFilters} />}
      {(selectedItem || (!listView && showList)) && <section className="panel case-panel" aria-label={selectedItem ? t("Case details") : t("Case list")}>
        {selectedItem ? <>
          <div className="panel-heading"><div className="panel-title"><ClipboardList size={17} /><h2>{t("Case details")}</h2></div><button className="icon-button" aria-label={t("Close case details")} title={t("Close case details")} onClick={() => onSelect(null)}><X size={17} /></button></div>
          <div className="case-details">
            <div className="detail-icon"><FolderOpen size={22} strokeWidth={1.5} /></div>
            <h3>{selectedItem.title}</h3><Status status={selectedItem.status} />
            {selectedItem.folder && <p className="case-folder"><FolderClosed size={14} /> {selectedItem.folder}</p>}
            <div className="detail-description"><h4>{t("Description")}</h4><p>{selectedItem.description || t('No description added.')}</p></div>
            <dl className="detail-dates"><div><dt>{t("Created")}</dt><dd>{dateLabel(selectedItem.createdAt)}</dd></div><div><dt>{t("Last opened")}</dt><dd>{dateLabel(selectedItem.lastOpenedAt)}</dd></div></dl>
            <button className="primary full" onClick={() => actions.onOpen(selectedItem)}>{t("Open case ")}<ArrowUpRight size={16} /></button>
            <button className="secondary full" onClick={() => actions.onCreateSubcase(selectedItem)}><Plus size={16} /> {t("Create subcase")}</button>
            <div className="detail-actions">
              <button className="secondary small" onClick={() => actions.onEdit(selectedItem)}><Pencil size={14} /> {t(" Edit")}</button>
              <button className="icon-button" title={t("Export case")} aria-label={t("Export case")} onClick={() => actions.onExport(selectedItem)}><Download size={16} /></button>
              <button className="icon-button" title={t("Duplicate case")} aria-label={t("Duplicate case")} onClick={() => actions.onDuplicate(selectedItem)}><Copy size={16} /></button>
              <button className="icon-button danger-icon" title={t("Move to trash")} aria-label={t("Move to trash")} onClick={() => actions.onDelete(selectedItem)}><Trash2 size={16} /></button>
            </div>
          </div>
        </> : <>
          <div className="panel-heading"><div className="panel-title"><ClipboardList size={17} /><h2>{t("Case list")}</h2></div><button className="icon-button" aria-label={t("Close case list")} onClick={() => setShowList(false)}><X size={17} /></button></div>
          <div className="list-tools">
            <label className="search-field"><Search size={15} /><input type="search" aria-label={t("Filter cases")} placeholder={t("Filter cases…")} value={query} onChange={(event) => setQuery(event.target.value)} /></label>
            <label className="sort-field"><ArrowDownUp size={14} /><select value={sort} aria-label={t("Sort cases")} onChange={(event) => setSort(event.target.value)}>
              <option value="recent">{t("Recent activity")}</option><option value="newest">{t("Newest first")}</option><option value="name">{t("Name")}</option>
            </select></label>
          </div>
          {items.length > 0 && <div className="organization-filters">
            <select aria-label={t("Case folder")} value={activeFolder} onChange={(event) => setFolder(event.target.value)}>
              <option value="">{t("All folders")}</option>{folders.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
            {activeFolder && <button className="text-button" onClick={() => setRenaming(true)}>{t("Rename folder")}</button>}
            <button className="icon-button" aria-label={t("Favorite cases")} title={t("Favorite cases")} aria-pressed={favorites} onClick={() => setFavorites(!favorites)}><Star size={16} /></button>
          </div>}
          {!ordered.length && !items.length && !query && filter === 'all' ? <div className="list-start"><FolderClosed size={20} strokeWidth={1.5} /><strong>{t("No investigations yet")}</strong><p>{t("New cases will appear here.")}</p></div>
            : <CaseRows items={ordered} onSelect={onSelect} empty={t("No cases match your filters.")} />}
        </>}
      </section>}
    </div>
    {renaming && <FolderNameDialog name={activeFolder} onClose={() => setRenaming(false)} onSave={async (name) => {
      await actions.onRenameFolder(activeFolder, name); setFolder(name); setRenaming(false);
    }} />}
  </div>;
}
