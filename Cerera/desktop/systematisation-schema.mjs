import templates from './systematisation-templates.json' with { type: 'json' };

export const templateLimits = { sections: 30, fields: 30, totalFields: 300, schemaLength: 100_000 };
export const templateIcons = ['person', 'company', 'incident', 'chronology', 'social', 'location', 'custom'];
const identifier = value => typeof value === 'string' && /^[a-zA-Z][\w-]{0,63}$/.test(value) && !Object.hasOwn(Object.prototype, value) && value !== 'prototype';
const label = (value, max, optional = false) => {
  if (optional && (value === undefined || (typeof value === 'string' && !value.trim()))) return '';
  if (typeof value !== 'string' || value.length > max || !value.trim()) throw new Error('Enter a card type name and names for every section and field.');
  return value.trim();
};

// Shared by the constructor and storage. Snapshots keep existing reports independent
// of later template edits, deletion, and imports into a different profile.
export function normalizeCustomTemplate(raw) {
  let value;
  try {
    const json = typeof raw === 'string' ? raw : JSON.stringify(raw);
    if (!json || json.length > templateLimits.schemaLength) throw new Error();
    value = JSON.parse(json);
  } catch { throw new Error('Invalid custom card type.'); }
  if (!value || typeof value !== 'object' || Array.isArray(value) || typeof value.id !== 'string' || !/^custom-[\w-]{1,57}$/.test(value.id)) throw new Error('Invalid custom card type.');
  if (!Array.isArray(value.sections) || !value.sections.length || value.sections.length > templateLimits.sections) throw new Error('Use 1–30 sections per card type.');
  const sections = new Set();
  let total = 0;
  return {
    id: value.id, title: label(value.title, 100), description: label(value.description, 500, true),
    icon: templateIcons.includes(value.icon) ? value.icon : 'custom',
    sections: value.sections.map(section => {
      if (!section || !identifier(section.id) || sections.has(section.id)) throw new Error('Invalid or duplicate card section.');
      sections.add(section.id);
      const table = section.columns !== undefined;
      const fields = table ? section.columns : section.fields;
      if ((table && section.fields !== undefined) || !Array.isArray(fields) || !fields.length || fields.length > templateLimits.fields || (total += fields.length) > templateLimits.totalFields) throw new Error('Use 1–30 fields per section and up to 300 fields per card type.');
      const keys = new Set();
      return { id: section.id, title: label(section.title, 120), [table ? 'columns' : 'fields']: fields.map(field => {
        if (!Array.isArray(field) || field.length < 2 || field.length > 3 || !identifier(field[0]) || keys.has(field[0]) || (field[2] !== undefined && !['text', 'textarea', 'date'].includes(field[2]))) throw new Error('Invalid or duplicate card field.');
        keys.add(field[0]);
        return [field[0], label(field[1], 120), ...(field[2] ? [field[2]] : [])];
      }) };
    }),
  };
}

export function resolveSystematisationTemplate(id, schema = '') {
  const builtin = templates.find(template => template.id === id);
  if (builtin) {
    if (schema) throw new Error('Built-in card types cannot be replaced.');
    return builtin;
  }
  if (!schema) throw new Error('Choose a valid Systematisation template (up to 600,000 characters).');
  const template = normalizeCustomTemplate(schema);
  if (template.id !== id) throw new Error('The card type does not match its saved structure.');
  return template;
}
