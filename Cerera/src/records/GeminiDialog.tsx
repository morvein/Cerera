// Localized interface
import { t, useLanguage } from "../i18n";
import { useEffect, useState } from 'react';
import { api, errorText } from '../api';
import { Dialog, ErrorMessage } from '../ui';

export function GeminiDialog({ sample, onApply, onClose }: {
  sample?: string; onApply?: (value: string) => void; onClose: () => void;
}) {
  useLanguage();
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void api.geminiStatus().then((value) => { if (active) setConfigured(value); })
      .catch((failure) => { if (active) setError(errorText(failure)); });
    return () => { active = false; };
  }, []);

  async function withStatus(action: () => Promise<void>) {
    setBusy(true); setError('');
    try { await action(); }
    catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  const proofread = sample !== undefined;
  const needsKey = !proofread || configured === false;
  const ready = configured !== null && !busy && (!needsKey || key.trim().length >= 12);
  return <Dialog title={proofread ? t("Correct with Gemini") : t("Gemini API key")} busy={busy} onClose={onClose}>
    <div className="dialog-form form-stack">
      {proofread ? <><p className="dialog-description">{t("Google Gemini receives the selected fragment below when you choose Send to Gemini.")}</p>
        <label>{t("Selected text")}<textarea aria-label={t("Selected text")} readOnly value={sample} rows={5} /></label></>
        : <p className="dialog-description">{configured ? t("An API key is saved for this profile.") : t("Add an API key from Google AI Studio. It is stored encrypted in this profile.")}</p>}
      {needsKey && result === null && <label>{t("Google AI Studio API key")}<input type="password" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={key} onChange={(event) => setKey(event.target.value)} /></label>}
      {result !== null && <label>{t("Suggested correction")}<textarea aria-label={t("Suggested correction")} readOnly value={result} rows={5} /></label>}
      <ErrorMessage message={error} />
      <div className="dialog-actions">
        {!proofread && configured && <button type="button" className="secondary" disabled={busy} onClick={() => void withStatus(async () => {
          await api.saveGeminiKey(null); setConfigured(false); setKey('');
        })}>{t("Remove key")}</button>}
        <button type="button" className="secondary" disabled={busy} onClick={onClose}>{result === null ? t("Cancel") : t("Discard changes")}</button>
        {result !== null ? <button type="button" className="primary" onClick={() => onApply?.(result)}>{t("Apply correction")}</button>
          : <button type="button" className="primary" disabled={!ready} onClick={() => void withStatus(async () => {
            if (needsKey) { await api.saveGeminiKey(key); setConfigured(true); setKey(''); }
            if (proofread) setResult(await api.correctReportText(sample));
            else onClose();
          })}>{busy ? t("Working…") : proofread ? t("Send to Gemini") : t("Save key")}</button>}
      </div>
    </div>
  </Dialog>;
}
