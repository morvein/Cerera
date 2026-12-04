import { useEffect, useRef, useState, type FormEvent } from 'react';
import { KeyRound, Send, Sparkles, Square, Trash2 } from 'lucide-react';
import { api, errorText, type GeminiMessage } from './api';
import { t, useLanguage } from './i18n';
import { GeminiDialog } from './records/GeminiDialog';
import { ErrorMessage } from './ui';
import './gemini.css';

const actions: Record<string, string> = {
  create_case: 'Investigation created.', update_case: 'Case details saved.', case_action: 'Investigation action completed',
  create_record: 'Record created', update_record: 'Record updated', record_action: 'Record action completed',
  create_graph: 'Graph created', update_graph: 'Graph updated', organize_file: 'Attachment organized',
  bookmark_report: 'Report bookmark updated', transfer_to_report: 'Transferred to report',
  update_editor_report: 'Editor report updated', copy_editor_report: 'Editor report copied',
  save_editor_template: 'Template saved',
};

export function GeminiWorkspace({ visible, caseId, caseTitle, onChanged }: {
  visible: boolean; caseId: string | null; caseTitle?: string; onChanged: () => Promise<void>;
}) {
  useLanguage();
  const [messages, setMessages] = useState<GeminiMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [keyDialog, setKeyDialog] = useState(false);
  const [allowChanges, setAllowChanges] = useState(true);
  const [error, setError] = useState('');
  const [stopping, setStopping] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => {
    let current = true;
    let timer: ReturnType<typeof setTimeout>;
    async function restore() {
      try {
        const state = await api.geminiState();
        if (!current) return;
        setMessages(state.messages); setBusy(state.busy);
        if (state.busy) timer = setTimeout(() => void restore(), 1000);
      } catch (failure) { if (current) setError(errorText(failure)); }
    }
    void restore();
    return () => { current = false; clearTimeout(timer); };
  }, []);
  useEffect(() => {
    if (!visible || keyDialog) return;
    let current = true;
    void api.geminiStatus().then(value => { if (current) setConfigured(value); }).catch(failure => { if (current) setError(errorText(failure)); });
    return () => { current = false; };
  }, [visible, keyDialog]);
  useEffect(() => { if (visible) end.current?.scrollIntoView({ block: 'nearest' }); }, [messages, busy, visible]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const message = draft.trim();
    if (!message || busy) return;
    setMessages(previous => [...previous, { role: 'user', text: message }]);
    setDraft(''); setError(''); setBusy(true); setStopping(false);
    try {
      const reply = await api.geminiChat({ message, caseId, allowChanges });
      if (!active.current) return;
      setMessages(previous => [...previous, { role: 'model', text: reply.text, reply }]);
      if (reply.actions.length) await onChanged();
    } catch (failure) {
      if (active.current) { setError(errorText(failure)); setDraft(message); }
    } finally { if (active.current) { setBusy(false); setStopping(false); } }
  }

  return <section className="gemini-page" hidden={!visible} aria-label={t('Gemini assistant')}>
    <div className="page-intro"><div><h1><Sparkles size={24} /> {t('Gemini assistant')}</h1><p>{t('Ask questions, review findings and improve your Cerera workspace.')}</p></div>
      <div className="gemini-header-actions"><button className="secondary" disabled={busy} onClick={() => setKeyDialog(true)}><KeyRound size={15} />{t('Manage API key')}</button>
        <button className="secondary" disabled={busy || !messages.length} onClick={() => {
          void api.geminiReset().then(() => { setMessages([]); setError(''); }).catch(failure => setError(errorText(failure)));
        }}><Trash2 size={15} />{t('New chat')}</button></div>
    </div>
    <div className="gemini-scope panel">
      <p>{t('Gemini can read saved investigations, records, graphs, attachments and reports, including the Polya report editor. Relevant materials and your messages are sent to Google when you send a request.')}</p>
      <div className="gemini-options"><span>{caseTitle ? t('Current investigation: {0}', caseTitle) : t('All investigations and the library')}</span>
        <label><input type="checkbox" checked={allowChanges} disabled={busy} onChange={event => setAllowChanges(event.target.checked)} />{t('Allow Gemini to make changes')}</label></div>
    </div>
    <div className="gemini-conversation" role="log" aria-live="polite" aria-busy={busy}>
      {!messages.length && <div className="gemini-empty"><Sparkles size={32} /><h2>{t('How can I help with Cerera?')}</h2><p>{t('Find inconsistencies, correct a report, organize records or suggest the next research steps.')}</p>
        <div className="gemini-suggestions">{['Review my investigations and suggest next steps', 'Find inconsistencies in the current investigation', 'Check my reports and suggest improvements'].map(suggestion =>
          <button className="secondary" key={suggestion} disabled={busy} onClick={() => setDraft(t(suggestion))}>{t(suggestion)}</button>)}</div>
      </div>}
      {messages.map((message, index) => <article key={index} className={`gemini-message gemini-${message.role}`}>
        <strong>{message.role === 'user' ? t('You') : 'Gemini'}</strong>
        {message.text && <div className="gemini-message-text">{message.text}</div>}
        {message.reply?.actions.length ? <details className="gemini-changes" open><summary>{t('Completed changes: {0}', message.reply.actions.length)}</summary>
          <ul>{message.reply.actions.map((action, number) => <li key={number}>{t(actions[action.operation] ?? 'Workspace updated')}{action.title ? ` · ${action.title}` : ''}</li>)}</ul>
        </details> : null}
        {message.reply?.error && <ErrorMessage message={message.reply.error} />}
      </article>)}
      {busy && <p className="gemini-working" role="status">{stopping ? t('Stopping Gemini…') : t('Gemini is reading materials and working on your request…')}</p>}
      <div ref={end} />
    </div>
    <form className="gemini-composer panel" onSubmit={event => void submit(event)}>
      {configured === false && <p className="dialog-description">{t('Add your Gemini API key in Settings first.')} <button type="button" className="text-button" onClick={() => setKeyDialog(true)}>{t('Manage API key')}</button></p>}
      <ErrorMessage message={error} />
      <textarea aria-label={t('Message to Gemini')} placeholder={t('Describe what to check or change…')} maxLength={20000} rows={3} value={draft} disabled={busy} onChange={event => setDraft(event.target.value)}
        onKeyDown={event => {
          if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          if (!event.repeat && configured === true && !busy && draft.trim()) event.currentTarget.form?.requestSubmit();
        }} />
      <div className="gemini-composer-actions"><small>{allowChanges ? t('Gemini can apply the changes you request. Completed changes appear in the chat.') : t('Advice mode: Gemini can read materials and give suggestions.')}</small>
        {busy ? <button type="button" className="secondary" disabled={stopping} onClick={() => {
          setStopping(true); void api.geminiCancel().catch(failure => { setError(errorText(failure)); setStopping(false); });
        }}><Square size={14} />{t('Stop')}</button>
          : <button className="primary" disabled={!draft.trim() || configured !== true}><Send size={15} />{t('Send to Gemini')}</button>}
      </div>
    </form>
    {keyDialog && <GeminiDialog onClose={() => setKeyDialog(false)} />}
  </section>;
}
