// Localized interface
import { t, useLanguage } from "./i18n";
import { LanguageSelect } from './i18n';
import { useEffect, useState, type FormEvent } from 'react';
import { CircleDot, Download, KeyRound, List, LogOut, Monitor, Moon, Sun, Upload } from 'lucide-react';
import { api, appVersion, errorText, type Preferences, type Profile } from './api';
import { Dialog, ErrorMessage } from './ui';
import { GeminiDialog } from './records/GeminiDialog';

export function Settings({ profile, onPreferences, onSignOut, notify, onRestore }: {
  profile: Profile; onPreferences: (changes: Partial<Preferences>) => void; onSignOut: () => void; notify: (message: string) => void; onRestore: () => Promise<void>;
}) {
  useLanguage();
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [backup, setBackup] = useState<'save' | 'restore' | null>(null);
  const [storage, setStorage] = useState('');
  const [gemini, setGemini] = useState(false);
  useEffect(() => { void api.workspacePath().then(setStorage).catch(() => {}); }, []);
  const { preferences } = profile;
  return <>
    <div className="page-intro"><div><h1>{t("Settings")}</h1><p>{t("Manage appearance and your local account.")}</p></div></div>
    <div className="settings-grid">
      <section className="panel"><div className="panel-heading"><h2>{t("Appearance")}</h2></div><div className="settings-body">
        <div className="settings-row"><span><strong>{t('Language')}</strong><small>{t('Interface language')}</small></span><LanguageSelect onChange={language=>onPreferences({language})}/></div>
        <div className="settings-row"><span><strong>{t("Theme")}</strong><small>{t("Applies across the workspace.")}</small></span><div className="segments" aria-label={t("Theme")}>
          <button aria-pressed={preferences.theme === 'system'} onClick={() => onPreferences({ theme: 'system' })}><Monitor size={14} /> {t("Follow system")}</button>
          <button aria-pressed={preferences.theme === 'light'} onClick={() => onPreferences({ theme: 'light' })}><Sun size={14} /> {t(" Light")}</button>
          <button aria-pressed={preferences.theme === 'dark'} onClick={() => onPreferences({ theme: 'dark' })}><Moon size={14} /> {t(" Dark")}</button>
        </div></div>
        <div className="settings-row"><span><strong>{t("Case menu")}</strong><small>{t("Choose how your cases are displayed.")}</small></span><div className="segments" role="group" aria-label={t("Case menu")}>
          <button aria-pressed={preferences.caseView !== 'list'} onClick={() => onPreferences({ caseView: 'bubbles' })}><CircleDot size={14} /> {t("Bubbles")}</button>
          <button aria-pressed={preferences.caseView === 'list'} onClick={() => onPreferences({ caseView: 'list' })}><List size={14} /> {t("List")}</button>
        </div></div>
        <label className="settings-row"><span><strong>{t("Compact sidebar")}</strong><small>{t("Use icons for navigation.")}</small></span><input type="checkbox" checked={preferences.compact} onChange={(event) => onPreferences({ compact: event.target.checked })} /></label>
        <label className="settings-row"><span><strong>{t("Reduced motion")}</strong><small>{t("Turn off interface transitions.")}</small></span><input type="checkbox" checked={preferences.reducedMotion} onChange={(event) => onPreferences({ reducedMotion: event.target.checked })} /></label>
      </div></section>
      <section className="panel"><div className="panel-heading"><h2>{t("Account")}</h2></div><div className="settings-body">
        <div className="settings-row"><span><strong>{profile.username}</strong><small>{t("Local profile")}</small></span></div>
        <div className="settings-row"><button className="secondary" onClick={() => setPasswordOpen(true)}><KeyRound size={15} /> {t(" Change password")}</button>
          <button className="secondary" onClick={onSignOut}><LogOut size={15} /> {t(" Sign out")}</button></div>
      </div></section>
      <section className="panel"><div className="panel-heading"><h2>{t("Workspace backup")}</h2></div><div className="settings-body">
        {storage && <div className="settings-row"><span><strong>{t("Local storage")}</strong><small className="workspace-path">{storage}</small></span></div>}
        <div className="settings-row"><button className="secondary" onClick={() => setBackup('save')}><Download size={15} /> {t(" Back up workspace")}</button>
          <button className="secondary" onClick={() => setBackup('restore')}><Upload size={15} /> {t(" Restore backup")}</button></div>
      </div></section>
      <section className="panel"><div className="panel-heading"><h2>{t("About")}</h2></div><div className="settings-body"><div className="settings-row"><span><strong>{t("Cerera")}</strong><small>{t("Local investigation workspace")}</small></span><span className="panel-meta">v{appVersion}</span></div></div></section>
      <section className="panel"><div className="panel-heading"><h2>{t("Gemini")}</h2></div><div className="settings-body">
        <div className="settings-row"><span><strong>{t("Gemini assistant")}</strong><small>{t("Chat, workspace analysis and changes to records and reports.")}</small></span>
          <button className="secondary" onClick={() => setGemini(true)}><KeyRound size={15} /> {t(" Manage API key")}</button></div>
      </div></section>
    </div>
    {gemini && <GeminiDialog onClose={() => setGemini(false)} />}
    {passwordOpen && <PasswordDialog onClose={() => setPasswordOpen(false)} onDone={() => { setPasswordOpen(false); notify('Password changed.'); }} />}
    {backup && <BackupDialog mode={backup} onClose={() => setBackup(null)} onDone={async (count) => {
      setBackup(null);
      if (count !== undefined) { await onRestore(); notify(`${count} investigations restored as copies.`); }
      else notify('Encrypted backup saved.');
    }} />}
  </>;
}

function BackupDialog({ mode, onClose, onDone }: { mode: 'save' | 'restore'; onClose: () => void; onDone: (count?: number) => Promise<void> }) {
  useLanguage();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return <Dialog title={mode === 'save' ? t("Create encrypted backup") : t("Restore encrypted backup")} onClose={onClose} busy={busy}>
    <form className="dialog-form form-stack" onSubmit={async (event) => {
      event.preventDefault(); const values = new FormData(event.currentTarget);
      const password = String(values.get('password'));
      if (mode === 'save' && password !== values.get('confirmation')) { setError('The passwords do not match.'); return; }
      setBusy(true); setError('');
      try {
        if (mode === 'save') { if (await api.backupWorkspace('save', password)) await onDone(); }
        else { const result = await api.backupWorkspace('restore', password); if (result) await onDone(result.cases.length); }
      } catch (failure) { setError(errorText(failure)); }
      finally { setBusy(false); }
    }}>
      <p className="dialog-description">{mode === 'save' ? t("The backup password protects a copy of your investigations, evidence and library.") : t("Restoring adds copies of the investigations and library entries to the current profile.")}</p>
      <label>{t("Backup password")}<input required autoFocus name="password" type="password" minLength={10} maxLength={128} /></label>
      {mode === 'save' && <label>{t("Confirm backup password")}<input required name="confirmation" type="password" minLength={10} maxLength={128} /></label>}
      <ErrorMessage message={error} />
      <div className="dialog-actions"><button type="button" className="secondary" disabled={busy} onClick={onClose}>{t("Cancel")}</button>
        <button className="primary" disabled={busy}>{busy ? t("Working…") : mode === 'save' ? t("Choose destination") : t("Choose backup file")}</button></div>
    </form>
  </Dialog>;
}

function PasswordDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  useLanguage();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const newPassword = String(form.get('new'));
    if (newPassword !== form.get('confirm')) { setError('The passwords do not match.'); return; }
    setBusy(true); setError('');
    try { await api.changePassword({ currentPassword: String(form.get('current')), newPassword }); onDone(); }
    catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }
  return <Dialog title={t("Change password")} onClose={onClose} busy={busy}>
    <form className="form-stack dialog-form" onSubmit={submit}>
      <label>{t("Current password")}<input name="current" type="password" autoComplete="current-password" required maxLength={128} /></label>
      <label>{t("New password")}<input name="new" type="password" autoComplete="new-password" required minLength={10} maxLength={128} /></label>
      <label>{t("Confirm new password")}<input name="confirm" type="password" autoComplete="new-password" required maxLength={128} /></label>
      <ErrorMessage message={error} />
      <div className="dialog-actions"><button type="button" className="secondary" onClick={onClose} disabled={busy}>{t("Cancel")}</button><button className="primary" disabled={busy}>{t("Save password")}</button></div>
    </form>
  </Dialog>;
}
