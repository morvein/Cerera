// Localized interface
import { t, useLanguage } from "../i18n";
import { useState, type FormEvent } from 'react';
import { errorText } from '../api';
import { Dialog, ErrorMessage } from '../ui';
import { parseBoardLink } from './media';
import { entityTypes, isContainer, type GraphNode } from './model';

export function GraphNameDialog({ title, onClose, onSubmit }: { title?: string; onClose: () => void; onSubmit: (title: string) => void | Promise<void> }) {
  useLanguage();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get('title')).trim();
    if (!name) { setError('Enter a graph name.'); return; }
    setBusy(true);
    setError('');
    try { await onSubmit(name); }
    catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }
  return <Dialog title={title ? t("Rename graph") : t("New graph")} onClose={onClose} busy={busy}>
    <form className="form-stack dialog-form" onSubmit={submit}>
      <label>{t("Graph name")}<input name="title" defaultValue={title} autoFocus required maxLength={100} placeholder={t("e.g. Event timeline")} /></label>
      <ErrorMessage message={error} />
      <div className="dialog-actions"><button type="button" className="secondary" disabled={busy} onClick={onClose}>{t("Cancel")}</button>
        <button className="primary" disabled={busy}>{busy ? t("Saving…") : title ? t("Rename graph") : t("Create graph")}</button></div>
    </form>
  </Dialog>;
}

export function BoardLinkDialog({ initial, onClose, onSubmit }: {
  initial?: { label: string; url: string }; onClose: () => void; onSubmit: (url: URL, label: string) => void;
}) {
  useLanguage();
  const [error, setError] = useState('');
  return <Dialog title={initial ? t("Edit link") : t("Add link")} onClose={onClose}>
    <form className="form-stack dialog-form" onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const url = parseBoardLink(String(form.get('url')));
      if (!url) { setError('Enter a valid HTTP or HTTPS address without embedded credentials.'); return; }
      onSubmit(url, String(form.get('label')).trim());
    }}>
      <label>{t("URL")}<input name="url" inputMode="url" autoFocus required maxLength={2048} defaultValue={initial?.url} placeholder={t("https://…")} /></label>
      <label>{t("Title")}<input name="label" maxLength={100} defaultValue={initial?.label} placeholder={t("Optional")} /></label>
      <ErrorMessage message={error} />
      <div className="dialog-actions"><button type="button" className="secondary" onClick={onClose}>{t("Cancel")}</button><button className="primary">{initial ? t("Save link") : t("Add link")}</button></div>
    </form>
  </Dialog>;
}

export function NodeDialog({ node, editing, onClose, onSubmit }: { node: GraphNode; editing: boolean; onClose: () => void; onSubmit: (node: GraphNode) => void }) {
  useLanguage();
  const [kind, setKind] = useState(node.kind);
  const [error, setError] = useState('');
  const container = isContainer(node);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const label = String(form.get('label')).trim();
    if (!label) { setError('Enter a name.'); return; }
    onSubmit({ ...node, label, kind, description: String(form.get('description') ?? '').trim(),
      entityType: kind === 'entity' ? String(form.get('entityType')) : '',
      ...(container ? { width: Number(form.get('width')), height: Number(form.get('height')) } : {}),
    });
  }
  const typeLabel = node.kind === 'group' ? 'group' : node.kind === 'frame' ? 'frame' : 'node';
  return <Dialog title={`${editing ? 'Edit' : 'Add'} ${typeLabel}`} onClose={onClose}>
    <form className="form-stack dialog-form" onSubmit={submit}>
      <label><span id="graph-node-name">{container ? t("Name") : t("Node name")}</span><input aria-labelledby="graph-node-name" name="label" defaultValue={node.label} required maxLength={100} autoFocus /></label>
      {container ? <div className="graph-form-columns">
        <label>{t("Width")}<input name="width" type="number" defaultValue={Math.round(node.width ?? 270)} min={100} max={40000} required /></label>
        <label>{t("Height")}<input name="height" type="number" defaultValue={Math.round(node.height ?? 158)} min={70} max={40000} required /></label>
      </div> : <>
        <label>{t("Appearance")}<select aria-label={t("Node appearance")} value={kind} onChange={(event) => setKind(event.target.value === 'entity' ? 'entity' : 'label')}><option value="label">{t("Text label")}</option><option value="entity">{t("Entity card")}</option></select></label>
        {kind === 'entity' && <label>{t("Entity type")}<select aria-label={t("Entity type")} name="entityType" defaultValue={node.entityType || 'Note'}>{entityTypes.map((type) => <option key={type} value={type}>{t(type)}</option>)}</select></label>}
      </>}
      <label>{t("Description")}<textarea aria-label={t("Node description")} name="description" rows={2} maxLength={1200} defaultValue={node.description} /></label>
      <ErrorMessage message={error} />
      <div className="dialog-actions"><button type="button" className="secondary" onClick={onClose}>{t("Cancel")}</button><button className="primary">{editing ? t("Save node") : t("Add {0}", t(typeLabel))}</button></div>
    </form>
  </Dialog>;
}
