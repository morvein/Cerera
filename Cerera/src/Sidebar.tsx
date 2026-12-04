// Localized interface
import { t, useLanguage } from "./i18n";
import {
  Archive, BookOpen, FileText, FolderClosed, FlaskConical, LayoutDashboard, ClipboardList,
  Network, PanelLeftClose, PanelLeftOpen, Plus, Search, Settings, Sparkles, Wrench,
} from 'lucide-react';
import type { CaseItem } from './api';
import { sections, type RecordKind } from './records/types';
import { Wordmark } from './Wordmark';

export type Route = 'investigations' | 'dashboard' | 'graphs' | 'trash' | 'settings' | 'systematisation' | 'gemini' | RecordKind;

const core = [
  { id: 'dashboard', name: 'Dashboard', icon: LayoutDashboard },
  { id: 'investigations', name: 'Investigations', icon: FolderClosed },
  { id: 'graphs', name: 'Intelligence Graph', icon: Network },
  { id: 'gemini', name: 'Gemini assistant', icon: Sparkles },
  { id: 'trash', name: 'Trash', icon: Archive },
] as const;
const modules = [
  { id: 'dossier', icon: BookOpen }, { id: 'report', icon: FileText },
  { id: 'hypothesis', icon: FlaskConical }, { id: 'tool', icon: Wrench },
] as const;

export function Sidebar({ username, route, compact, cases, activeCaseId, onRoute, onHome, onCompact, onSearch, onCreate, onOpen }: {
  username: string; route: Route; compact: boolean; onRoute: (name: Route) => void; onHome: () => void; onCompact: () => void;
  cases: CaseItem[]; activeCaseId?: string; onSearch: () => void; onCreate: () => void; onOpen: (item: CaseItem) => void;
}) {
  useLanguage();
  const collapseLabel = compact ? 'Expand sidebar' : 'Collapse sidebar';
  const recent = [...cases].sort((a, b) => (b.lastOpenedAt ?? b.updatedAt).localeCompare(a.lastOpenedAt ?? a.updatedAt)).slice(0, 6);
  return <aside className="sidebar" aria-label={t("Sidebar")}>
    <div className="sidebar-head">
      <Wordmark onHome={onHome} title={t('All investigations')} />
      <button className="icon-button collapse" title={t(collapseLabel)} aria-label={t(collapseLabel)} onClick={onCompact}>
        {compact ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
      </button>
    </div>
    <nav aria-label={t("Main navigation")} className="sidebar-nav">
      <div className="sidebar-shortcuts">
        <button className="nav-item" title={t("Create investigation")} aria-label={t("Create investigation")} onClick={onCreate}><Plus size={17} /><span>{t("New investigation")}</span></button>
        <button className="nav-item" title={t("Search workspace (Ctrl K)")} aria-label={t("Search workspace")} onClick={onSearch}><Search size={17} /><span>{t("Search")}</span><kbd>{t("Ctrl K")}</kbd></button>
      </div>
      <div className="nav-group">
        <p className="nav-heading">{t("Workspace")}</p>
        {core.map(({ id, name, icon: Icon }) => <button key={id} title={t(name)} aria-label={t(name)} className="nav-item" aria-current={route === id ? 'page' : undefined} onClick={() => onRoute(id)}>
          <Icon size={17} /><span>{t(name)}</span>
        </button>)}
      </div>
      {recent.length > 0 && <div className="nav-group recent-cases" aria-label={t("Recent investigations")}>
        <p className="nav-heading">{t("Recent investigations")}</p>
        {recent.map((item) => <button key={item.id} className="nav-item recent-case" title={item.title} aria-label={t("Open recent investigation {0}", item.title)}
          aria-current={activeCaseId === item.id ? 'true' : undefined} onClick={() => onOpen(item)}>
          <FolderClosed size={15} /><span>{item.title}</span>
        </button>)}
      </div>}
      <div className="nav-group" aria-label={t("Records and tools")}>
        <p className="nav-heading">{t("Records and tools")}</p>
        <button className="nav-item" title={t("Systematisation")} aria-label={t("Systematisation")} aria-current={route === 'systematisation' ? 'page' : undefined} onClick={() => onRoute('systematisation')}><ClipboardList size={17} /><span>{t("Systematisation")}</span></button>
        {modules.map(({ id, icon: Icon }) => <button key={id} className="nav-item" title={t(sections[id].name)} aria-label={t(sections[id].name)} aria-current={route === id ? 'page' : undefined} onClick={() => onRoute(id)}><Icon size={17} /><span>{t(sections[id].name)}</span></button>)}
      </div>
    </nav>
    <div className="sidebar-bottom">
      <button className="nav-item" title={t("Settings")} aria-label={t("Settings")} aria-current={route === 'settings' ? 'page' : undefined} onClick={() => onRoute('settings')}><Settings size={17} /><span>{t("Settings")}</span></button>
      <button className="profile" title={username} aria-label={t("Account settings for {0}", username)} onClick={() => onRoute('settings')}>
        <div className="avatar" aria-hidden="true">{Array.from(username).slice(0, 2).join('').toUpperCase()}</div>
        <div className="profile-text"><strong>{username}</strong><small>{t("Local profile")}</small></div>
      </button>
    </div>
  </aside>;
}
