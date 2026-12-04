import templates from './systematisation-templates.json' with { type: 'json' };
import { InputError } from './investigations.mjs';
import { normalizeCustomTemplate, resolveSystematisationTemplate } from './systematisation-schema.mjs';

export { templates };

export function normalizeSystematisationSchema(raw) {
  try { return JSON.stringify(normalizeCustomTemplate(raw)); }
  catch (error) { throw new InputError(error.message); }
}

export function normalizeSystematisation(templateId, raw, schema = '') {
  let template;
  try { template = resolveSystematisationTemplate(templateId, schema); }
  catch (error) { throw new InputError(error.message); }
  if (!template || typeof raw !== 'string' || raw.length > 600_000) throw new InputError('Choose a valid Systematisation template (up to 600,000 characters).');
  let data;
  try { data = JSON.parse(raw); } catch { throw new InputError('Invalid Systematisation data.'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new InputError('Invalid Systematisation data.');
  const text = value => {
    if (value === undefined) return '';
    if (typeof value !== 'string' || value.length > 4000) throw new InputError('Enter up to 4,000 characters in each report field.');
    return value.trim();
  };
  const output = {};
  for (const section of template.sections) {
    const entry = data[section.id];
    if (section.columns) {
      if (entry !== undefined && (!Array.isArray(entry) || entry.length > 150)) throw new InputError('Use up to 150 rows per report table.');
      output[section.id] = (entry ?? []).map(row => {
        if (!row || typeof row !== 'object' || Array.isArray(row)) throw new InputError('Invalid report table row.');
        return Object.fromEntries(section.columns.map(([key]) => [key, text(row[key])]));
      });
    } else {
      if (entry !== undefined && (!entry || typeof entry !== 'object' || Array.isArray(entry))) throw new InputError('Invalid report section.');
      output[section.id] = Object.fromEntries(section.fields.map(([key]) => [key, text(entry?.[key])]));
    }
  }
  const normalized = JSON.stringify(output);
  if (normalized.length > 600_000) throw new InputError('This report exceeds 600,000 characters.');
  return normalized;
}
