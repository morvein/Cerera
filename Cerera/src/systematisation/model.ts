import definitions from '../../desktop/systematisation-templates.json' with { type: 'json' };
import { resolveSystematisationTemplate, type Template } from '../../desktop/systematisation-schema.mjs';
import { t } from '../i18n';

export type { Field, Section, Template } from '../../desktop/systematisation-schema.mjs';
export type ReportData = Record<string, Record<string, string> | Record<string, string>[]>;
export const templates = definitions as Template[];
export const customTemplate = (template: Template) => template.id.startsWith('custom-');
export const templateLabel = (template: Template, value: string) => customTemplate(template) ? value : t(value);
export function templateForRecord(item: { fields: Record<string, string> }): Template | undefined {
  try { return resolveSystematisationTemplate(item.fields.sysTemplate, item.fields.sysSchema); }
  catch { return undefined; }
}
export function templateFields(template: Template) {
  return { sysTemplate: template.id, sysSchema: customTemplate(template) ? JSON.stringify(template) : '' };
}
export function emptyData(template: Template): ReportData {
  return Object.fromEntries(template.sections.map(section => [section.id, section.columns ? [] : Object.fromEntries(section.fields!.map(([key]) => [key, '']))]));
}
