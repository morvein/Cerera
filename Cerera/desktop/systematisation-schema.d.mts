export type Field = [string, string, ('text' | 'textarea' | 'date')?];
export type Section = { id: string; title: string; fields?: Field[]; columns?: Field[] };
export type Template = { id: string; title: string; description: string; icon: string; sections: Section[] };
export const templateLimits: { sections: number; fields: number; totalFields: number; schemaLength: number };
export const templateIcons: string[];
export function normalizeCustomTemplate(raw: unknown): Template;
export function resolveSystematisationTemplate(id: string, schema?: string): Template;
