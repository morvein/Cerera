// Localized interface
import { t, useLanguage } from "./i18n";
import { useState, type FormEvent } from 'react';
import { errorText, statusName, type CaseEdit, type CaseItem, type CaseStatus } from './api';
import { Dialog, ErrorMessage } from './ui';

export function CaseEditor({ item, parent, onSave, onClose }: { item?: CaseItem; parent?: CaseItem; onSave: (draft: CaseEdit) => Promise<void>; onClose: () => void }) {
  useLanguage();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [description, setDescription] = useState(item?.description ?? '');
  return <Dialog title={item ? t("Edit investigation") : parent ? t("New subcase") : t("New investigation")} onClose={onClose} busy={busy}>
    <form className="form-stack dialog-form" onSubmit={async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      setError(''); setBusy(true);
      try {
        await onSave({ title: String(data.get('title')), description: String(data.get('description')),
          folder: String(data.get('folder')), favorite: data.has('favorite'), status: (data.get('status') ?? 'active') as CaseStatus });
      } catch (failure) { setError(errorText(failure)); }
      finally { setBusy(false); }
    }}>
      {parent && <p className="dialog-description">{t("Parent case: {0}", parent.title)}</p>}
      <label>{t("Case name")}<input name="title" autoFocus required maxLength={100} defaultValue={item?.title} placeholder={t("e.g. Corporate ownership review")} /></label>
      <label>{t("Description ")}<small>{t("Optional")}</small><textarea name="description" rows={4} maxLength={4000} value={description} onChange={(event) => setDescription(event.target.value)} placeholder={t("What are you investigating?")} /></label>
      <label>{t("Folder")}<input name="folder" maxLength={80} defaultValue={item?.folder} placeholder={t("Optional folder name")} /></label>
      <label className="check-label"><input type="checkbox" name="favorite" defaultChecked={item?.favorite} /> {t(" Favorite")}</label>
      {item && <label><span id="case-status-label">{t("Status")}</span><select name="status" aria-labelledby="case-status-label" defaultValue={item.status}>
        {Object.entries(statusName).map(([value, label]) => <option value={value} key={value}>{t(label)}</option>)}
      </select></label>}
      <ErrorMessage message={error} />
      <div className="dialog-actions"><button type="button" className="secondary" disabled={busy} onClick={onClose}>{t("Cancel")}</button><button className="primary" disabled={busy}>{busy ? t("Saving…") : item ? t("Save changes") : parent ? t("Create subcase") : t("Create case")}</button></div>
    </form>
  </Dialog>;
}

export function DeleteCaseDialog({ item, onDelete, onClose }: { item: CaseItem; onDelete: () => Promise<void>; onClose: () => void }) {
  useLanguage();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return <Dialog title={t("Move investigation to trash?")} onClose={onClose} busy={busy}>
    <div className="dialog-form">
      <p className="dialog-description">“{item.title}{t("” will be removed from the map. You can restore it from Trash.")}</p>
      <p className="dialog-description">{t("Subcases will be hidden until this case is restored.")}</p>
      <ErrorMessage message={error} />
      <div className="dialog-actions"><button className="secondary" onClick={onClose} disabled={busy}>{t("Cancel")}</button><button className="danger" disabled={busy} onClick={async () => {
        setBusy(true); setError('');
        try { await onDelete(); }
        catch (failure) { setError(errorText(failure)); }
        finally { setBusy(false); }
      }}>{t("Move to trash")}</button></div>
    </div>
  </Dialog>;
}
