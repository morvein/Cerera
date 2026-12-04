// Localized interface
import { t, useLanguage } from "../i18n";
import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Search } from 'lucide-react';
import { api, dateLabel, errorText, type CaseItem } from '../api';
import { Dialog, ErrorMessage } from '../ui';
import { sections, type SearchResult } from './types';

function label(item: SearchResult) {
  if (item.kind === 'case') return 'Investigation';
  if (item.kind === 'graph') return 'Graph';
  return sections[item.kind].singular;
}

export function WorkspaceSearch({ items, caseId, onOpen, onClose }: {
  items: CaseItem[]; caseId?: string; onOpen: (item: SearchResult) => Promise<void>; onClose: () => void;
}) {
  useLanguage();
  const [scope, setScope] = useState<'workspace' | 'case'>(caseId ? 'case' : 'workspace');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => {
    if (!query.trim()) return;
    let current = true;
    setLoading(true); setResults([]); setError('');
    const timer = window.setTimeout(() => {
      void api.searchWorkspace(query.trim(), scope === 'case' ? caseId : null).then((found) => { if (current) setResults(found); })
        .catch((failure) => { if (current) setError(errorText(failure)); }).finally(() => { if (current) setLoading(false); });
    }, 150);
    return () => { current = false; window.clearTimeout(timer); };
  }, [query, caseId, scope]);
  const visible: SearchResult[] = query.trim() ? results : items.filter((item) => item.lastOpenedAt && (scope !== 'case' || item.id === caseId))
    .sort((a, b) => b.lastOpenedAt!.localeCompare(a.lastOpenedAt!)).slice(0, 10)
    .map((item) => ({ id: item.id, kind: 'case', caseId: item.id, title: item.title, caseTitle: '', updatedAt: item.lastOpenedAt! }));
  async function pick(item: SearchResult) {
    setBusy(true); setError('');
    try { await onOpen(item); }
    catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }
  return <Dialog title={t("Search workspace")} onClose={onClose} busy={busy}><div className="dialog-form search-dialog">
    <form onSubmit={(event) => { event.preventDefault(); if (!busy && visible[0]) void pick(visible[0]); }}>
      <label className="search-field"><Search size={17} /><input ref={input} type="search" aria-label={t("Search workspace entries")} placeholder={t("Search cases, records and graphs…")} maxLength={160}
        value={query} onChange={(event) => setQuery(event.target.value)} /></label>
    </form>
    {caseId && <div className="record-scope-controls"><select aria-label={t("Search scope")} value={scope} onChange={(event) => setScope(event.target.value as 'workspace' | 'case')}>
      <option value="workspace">{t("Entire workspace")}</option><option value="case">{t("Current investigation")}</option></select></div>}
    <ErrorMessage message={error} />
    <p className="search-caption">{query.trim() ? loading ? t("Searching…") : `${visible.length} ${visible.length === 1 ? 'result' : 'results'}` : t("Recently opened")}</p>
    <div className="search-results">{visible.map((item) => <button className="case-row" key={`${item.kind}-${item.id}`} disabled={busy} onClick={() => void pick(item)}>
      <Search size={15} /><span><strong>{item.title}</strong><small>{t(label(item))} · {item.caseTitle || dateLabel(item.updatedAt)}</small></span><ArrowUpRight size={14} /></button>)}</div>
    {!visible.length && !loading && <p className="list-empty">{query.trim() ? t("No records match this search.") : t("Type a name, tag or a phrase from a document.")}</p>}
  </div></Dialog>;
}
