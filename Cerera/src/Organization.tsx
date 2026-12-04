// Localized interface
import { t, useLanguage } from "./i18n";
import { useState } from 'react';
import { FolderClosed, Pencil, Search, Star } from 'lucide-react';
import { errorText, type Organization } from './api';
import { Dialog, ErrorMessage } from './ui';

export function FolderNameDialog({ name, onSave, onClose }: {
  name: string; onSave: (name: string) => Promise<void>; onClose: () => void;
}) {
  useLanguage();
  return <OrganizationForm title={t("Rename folder")} initial={{ folder: name }} rename onSave={async ({ folder }) => onSave(folder)} onClose={onClose} />;
}

type Details = Required<Organization>;

function OrganizationForm({ title, initial, rename, onSave, onClose }: {
  title: string; initial: Organization; rename?: boolean; onSave: (details: Details) => Promise<void>; onClose: () => void;
}) {
  useLanguage();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return <Dialog title={title} busy={busy} onClose={onClose}><form className="dialog-form form-stack" onSubmit={async (event) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const folder = String(values.get('folder')).trim();
    if (rename && !folder) { setError('Enter a folder name.'); return; }
    setBusy(true); setError('');
    try { await onSave({ folder, favorite: values.has('favorite') }); }
    catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }}>
    <label>{t("Folder name")}<input name="folder" maxLength={80} autoFocus defaultValue={initial.folder} required={rename} placeholder={t("Optional folder name")} /></label>
    {!rename && <label className="check-label"><input type="checkbox" name="favorite" defaultChecked={initial.favorite} /> {t(" Favorite")}</label>}
    <ErrorMessage message={error} />
    <div className="dialog-actions"><button className="secondary" type="button" disabled={busy} onClick={onClose}>{t("Cancel")}</button>
      <button className="primary" disabled={busy}>{rename ? t("Rename") : t("Save details")}</button></div>
  </form></Dialog>;
}

export type OrganizedItem = Organization & { id: string; name: string; detail: string };

export function OrganizedList({ title, items, onClose, onEdit, onRename, onOpen, onAdd }: {
  title: string; items: OrganizedItem[]; onClose: () => void;
  onEdit: (id: string, details: Details) => Promise<void>; onRename: (old: string, name: string) => Promise<void>;
  onOpen: (id: string) => Promise<void>; onAdd?: () => Promise<void>;
}) {
  useLanguage();
  const [query, setQuery] = useState('');
  const [folder, setFolder] = useState('');
  const [favorites, setFavorites] = useState(false);
  const [editing, setEditing] = useState<OrganizedItem | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const folders = [...new Set(items.flatMap((item) => item.folder ? [item.folder] : []))].sort();
  const selectedFolder = folders.includes(folder) ? folder : '';
  const matches = items.filter((item) => (!favorites || item.favorite) && (!selectedFolder || item.folder === selectedFolder)
    && `${item.name}\n${item.folder ?? ''}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));

  async function run(action: () => Promise<void>) {
    setBusy(true); setError('');
    try { await action(); }
    catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  if (editing) return <OrganizationForm key={editing.id} title={t("Organize {0}", editing.name)} initial={editing}
    onClose={() => setEditing(null)} onSave={async (details) => { await onEdit(editing.id, details); setEditing(null); }} />;
  if (renaming) return <FolderNameDialog key="rename" name={selectedFolder} onClose={() => setRenaming(false)} onSave={async (name) => {
    await onRename(selectedFolder, name); setFolder(name); setRenaming(false);
  }} />;

  return <Dialog key="library" title={title} onClose={onClose} busy={busy}><div className="dialog-form organized-library">
    <label className="search-field"><Search size={15} /><input type="search" aria-label={t("Search {0}", title.toLowerCase())} placeholder={t("Filter by name or folder…")} value={query} onChange={(event) => setQuery(event.target.value)} /></label>
    <div className="organization-filters">
      <select aria-label={t("Filter by folder")} value={selectedFolder} onChange={(event) => setFolder(event.target.value)}>
        <option value="">{t("All folders")}</option>{folders.map((name) => <option key={name} value={name}>{name}</option>)}
      </select>
      {selectedFolder && <button className="text-button" onClick={() => setRenaming(true)}>{t("Rename folder")}</button>}
      <button className="icon-button" title={t("Favorites")} aria-label={t("Favorites")} aria-pressed={favorites} onClick={() => setFavorites(!favorites)}><Star size={16} /></button>
      {onAdd && <button className="secondary small" disabled={busy} onClick={() => void run(onAdd)}>{t("Add files")}</button>}
    </div>
    <ErrorMessage message={error} />
    <ul className="case-rows">{matches.map((item) => <li key={item.id}>
      <button className="case-row" disabled={busy} onClick={() => void run(() => onOpen(item.id))}>
        {item.favorite ? <Star size={15} /> : <FolderClosed size={15} />}
        <span><strong>{t(item.name)}</strong><small>{item.folder ? `${item.folder} · ` : ''}{t(item.detail)}</small></span>
      </button>
      <button className="icon-button" aria-label={t("Organize {0}", t(item.name))} title={t("Edit folder and favorite")} disabled={busy} onClick={() => setEditing(item)}><Pencil size={15} /></button>
    </li>)}</ul>
    {!matches.length && <p className="list-empty">{items.length ? t("No items match these filters.") : t("No items yet.")}</p>}
  </div></Dialog>;
}
