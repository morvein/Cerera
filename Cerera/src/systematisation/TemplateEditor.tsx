import { useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Save, Trash2 } from 'lucide-react';
import { normalizeCustomTemplate, templateIcons, templateLimits } from '../../desktop/systematisation-schema.mjs';
import { errorText } from '../api';
import { t, useLanguage } from '../i18n';
import { Dialog, ErrorMessage } from '../ui';
import { type Field, type Section, type Template } from './model';

const id = (prefix: string) => `${prefix}-${crypto.randomUUID()}`;
const newField = (): Field => [id('field'), '', 'text'];
const newSection = (): Section => ({ id: id('section'), title: '', fields: [newField()] });
const iconLabels = ['Person', 'Organisation', 'Incident', 'Chronology', 'Social media', 'Location', 'Custom card type'];

export function TemplateEditor({ initial, existing, onSave, onClose }: {
  initial: Template; existing: boolean; onSave: (template: Template) => Promise<void>; onClose: () => void;
}) {
  useLanguage();
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fieldCount = draft.sections.reduce((sum, section) => sum + (section.fields ?? section.columns ?? []).length, 0);
  function updateSection(index: number, patch: Partial<Section>) {
    setDraft(value => ({ ...value, sections: value.sections.map((section, at) => at === index ? { ...section, ...patch } : section) }));
  }
  function updateFields(index: number, fields: Field[]) {
    updateSection(index, draft.sections[index].columns ? { columns: fields } : { fields });
  }
  function moveSection(index: number, offset: number) {
    setDraft(value => {
      const sections = [...value.sections];
      [sections[index], sections[index + offset]] = [sections[index + offset], sections[index]];
      return { ...value, sections };
    });
  }
  return <Dialog title={existing ? t('Edit card type') : t('Create card type')} busy={busy} onClose={onClose}>
    <form className="dialog-form sys-template-builder" onSubmit={async event => {
      event.preventDefault(); setBusy(true); setError('');
      try { await onSave(normalizeCustomTemplate(draft)); }
      catch (failure) { setError(errorText(failure)); }
      finally { setBusy(false); }
    }}>
      <p className="dialog-description">{t('Create your own structure. This card type will be available in every investigation in your profile.')}</p>
      {existing && <p className="sys-builder-note">{t('Changes apply to new reports. Existing reports keep their saved structure and findings.')}</p>}
      <fieldset disabled={busy} className="sys-builder-fields">
        <div className="sys-builder-details">
          <label>{t('Card type name')}<input autoFocus required maxLength={100} value={draft.title} placeholder={t('For example: Vehicle or Bank account')} onChange={event => setDraft({ ...draft, title: event.target.value })}/></label>
          <label>{t('Card icon')}<select aria-label={t('Card icon')} value={draft.icon} onChange={event => setDraft({ ...draft, icon: event.target.value })}>{templateIcons.map((icon, index) => <option key={icon} value={icon}>{t(iconLabels[index])}</option>)}</select></label>
          <label className="sys-wide">{t('Card type description')}<textarea rows={2} maxLength={500} value={draft.description} onChange={event => setDraft({ ...draft, description: event.target.value })}/></label>
        </div>
        <div className="sys-builder-sections">{draft.sections.map((section, index) => {
          const fields = section.fields ?? section.columns ?? [];
          const table = Boolean(section.columns);
          return <section className="sys-builder-section" key={section.id}>
            <div className="sys-builder-section-heading"><strong>{t('Section {0}', index + 1)}</strong><div className="sys-actions">
              <button type="button" className="icon-button" disabled={index === 0} title={t('Move section up')} aria-label={t('Move section {0} up', index + 1)} onClick={() => moveSection(index, -1)}><ArrowUp size={15}/></button>
              <button type="button" className="icon-button" disabled={index === draft.sections.length - 1} title={t('Move section down')} aria-label={t('Move section {0} down', index + 1)} onClick={() => moveSection(index, 1)}><ArrowDown size={15}/></button>
              <button type="button" className="icon-button" disabled={draft.sections.length === 1} title={t('Remove section')} aria-label={t('Remove section {0}', index + 1)} onClick={() => setDraft({ ...draft, sections: draft.sections.filter((_, at) => at !== index) })}><Trash2 size={15}/></button>
            </div></div>
            <div className="sys-builder-details">
              <label>{t('Section name')}<input required maxLength={120} value={section.title} onChange={event => updateSection(index, { title: event.target.value })}/></label>
              <label>{t('Section layout')}<select aria-label={t('Section layout')} value={table ? 'table' : 'fields'} onChange={event => updateSection(index, event.target.value === 'table' ? { fields: undefined, columns: fields } : { columns: undefined, fields })}><option value="fields">{t('Fields')}</option><option value="table">{t('Table with repeatable rows')}</option></select></label>
            </div>
            <div className="sys-builder-field-list">{fields.map((field, at) => <div className="sys-builder-field" key={field[0]}>
              <label>{table ? t('Column name') : t('Field name')}<input required maxLength={120} value={field[1]} onChange={event => updateFields(index, fields.map((value, position) => position === at ? [value[0], event.target.value, value[2] ?? 'text'] : value))}/></label>
              {!table && <label>{t('Field type')}<select aria-label={t('Field type')} value={field[2] ?? 'text'} onChange={event => updateFields(index, fields.map((value, position) => position === at ? [value[0], value[1], event.target.value as Field[2]] : value))}><option value="text">{t('Short text')}</option><option value="textarea">{t('Long text')}</option><option value="date">{t('Date')}</option></select></label>}
              <button type="button" className="icon-button" disabled={fields.length === 1} title={table ? t('Remove column') : t('Remove field')} aria-label={t('Remove field {0} from section {1}', at + 1, index + 1)} onClick={() => updateFields(index, fields.filter((_, position) => position !== at))}><Trash2 size={15}/></button>
            </div>)}</div>
            <button type="button" className="secondary small" disabled={fields.length >= templateLimits.fields || fieldCount >= templateLimits.totalFields} onClick={() => updateFields(index, [...fields, newField()])}><Plus size={14}/>{table ? t('Add column') : t('Add field')}</button>
          </section>;
        })}</div>
        <button type="button" className="secondary" disabled={draft.sections.length >= templateLimits.sections || fieldCount >= templateLimits.totalFields} onClick={() => setDraft({ ...draft, sections: [...draft.sections, newSection()] })}><Plus size={15}/>{t('Add section')}</button>
      </fieldset>
      <ErrorMessage message={error}/>
      <div className="dialog-actions"><button type="button" className="secondary" disabled={busy} onClick={onClose}>{t('Cancel')}</button><button type="submit" className="primary" disabled={busy}><Save size={15}/>{busy ? t('Saving…') : t('Save card type')}</button></div>
    </form>
  </Dialog>;
}
