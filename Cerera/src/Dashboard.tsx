// Localized interface
import { t, useLanguage } from "./i18n";
import type { ReactNode } from 'react';
import { ArrowLeft, ArrowUpRight, CalendarDays, CircleCheck, Clock3, Download, FolderClosed, History, Network, Pencil } from 'lucide-react';
import { dateLabel, timeLabel, type Activity, type CaseItem, type DashboardData } from './api';
import { CaseRows } from './Cases';
import { Status } from './ui';
import { caseKinds, sections, type CaseRecordKind } from './records/types';

const actions: Record<Activity['action'], string> = {
  created: 'Investigation created', updated: 'Case details updated', duplicated: 'Investigation duplicated', deleted: 'Moved to trash', restored: 'Restored from trash',
  graphCreated: 'Graph created', graphRenamed: 'Graph renamed',
  recordCreated: 'Record created', recordUpdated: 'Record updated', recordDeleted: 'Record moved to trash', recordRestored: 'Record restored', caseImported: 'Investigation imported',
};

export function Dashboard({ data, cases, onCases, onOpen, onEdit, onGraphs, onSection, onExport, subcases }: {
  data: DashboardData | null; cases: CaseItem[]; onCases: () => void; onOpen: (item: CaseItem) => void; onEdit: (item: CaseItem) => void;
  onGraphs: () => void; onSection: (kind: CaseRecordKind | 'systematisation') => void; onExport: (item: CaseItem) => void;
  subcases?: ReactNode;
}) {
  useLanguage();
  if (!data) {
    const recent = cases.filter((item) => item.lastOpenedAt).sort((a, b) => b.lastOpenedAt!.localeCompare(a.lastOpenedAt!));
    return <><div className="page-intro"><div><h1>{t("Dashboard")}</h1><p>{t("Pick up where you left off.")}</p></div><button className="primary" onClick={onCases}><FolderClosed size={16} /> {t(" Browse investigations")}</button></div>
      <section className="panel"><div className="panel-heading"><div className="panel-title"><History size={17} /><h2>{t("Recently opened")}</h2></div></div>
        <CaseRows items={recent} onSelect={onOpen} empty={t("Open a case to see it here.")} />
      </section></>;
  }
  const { item, activity, graphs, counts } = data;
  const parent = cases.find(entry => entry.id === item.parentId);
  return <>
    <button className="text-button back-button" onClick={onCases}><ArrowLeft size={16} /> {t(" All investigations")}</button>
    {parent && <button className="text-button back-button" onClick={() => onOpen(parent)}><ArrowLeft size={16} /> {t("Back to case: {0}", parent.title)}</button>}
    <div className="page-intro dashboard-intro"><div><h1>{item.title}</h1><p>{t("Investigation dashboard")}</p></div><div className="case-page-actions">
      <button className="secondary" onClick={() => onExport(item)}><Download size={16} /> {t(" Export case")}</button><button className="secondary" onClick={() => onEdit(item)}><Pencil size={16} /> {t(" Edit case")}</button></div></div>
    <div className="summary-grid">
      <div className="panel summary-card"><span><CircleCheck size={16} /> {t(" Status")}</span><Status status={item.status} /></div>
      <div className="panel summary-card"><span><CalendarDays size={16} /> {t(" Created")}</span><strong>{dateLabel(item.createdAt)}</strong></div>
      <div className="panel summary-card"><span><Clock3 size={16} /> {t(" Last opened")}</span><strong>{dateLabel(item.lastOpenedAt)}</strong></div>
    </div>
    {subcases && <div className="subcases-workspace">{subcases}</div>}
    <div className="dashboard-grid">
      <section className="panel"><div className="panel-heading"><div className="panel-title"><FolderClosed size={17} /><h2>{t("Case overview")}</h2></div></div>
        <div className="overview-body"><h3>{t("Description")}</h3><p>{item.description || t('No description added.')}</p></div>
      </section>
      <section className="panel"><div className="panel-heading"><div className="panel-title"><History size={17} /><h2>{t("Recent activity")}</h2></div></div>
        {activity.length ? <ol className="activity-list">{activity.map((record, index) => <li key={`${record.timestamp}-${index}`}><i /><div><strong>{t(actions[record.action])}{record.title ? ` · ${record.title}` : ''}</strong><time dateTime={record.timestamp}>{timeLabel(record.timestamp)}</time></div></li>)}</ol> : <p className="list-empty">{t("No activity recorded.")}</p>}
      </section>
      <section className="panel"><div className="panel-heading"><div className="panel-title"><FolderClosed size={17} /><h2>{t("Case records")}</h2></div></div>
        <div className="overview-body case-section-links"><button className="secondary small" onClick={() => onSection('systematisation')}>{t("Systematisation")}</button>{caseKinds.filter(kind => kind !== 'entity' && kind !== 'source').map((kind) => <button key={kind} className="secondary small" onClick={() => onSection(kind)}><strong>{counts[kind]}</strong> {t(sections[kind].name)}</button>)}</div>
      </section>
      <section className="panel"><div className="panel-heading"><div className="panel-title"><Network size={17} /><h2>{t("Intelligence Graph")}</h2></div>
        <button className="secondary small" onClick={onGraphs}>{t("Open graphs ")}<ArrowUpRight size={14} /></button></div>
        <div className="overview-body graph-dashboard-data"><span><strong>{graphs.length}</strong> {t(" Graphs")}</span>
          <span><strong>{graphs.reduce((sum, graph) => sum + graph.nodeCount, 0)}</strong> {t(" Nodes")}</span>
          <span><strong>{graphs.reduce((sum, graph) => sum + graph.connectionCount, 0)}</strong> {t(" Connections")}</span></div>
      </section>
    </div>
  </>;
}
