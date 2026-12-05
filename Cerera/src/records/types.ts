import type { JSONContent } from '@tiptap/core';
import type { ReportSheet } from './reportModel';
import { emptyWriting } from './reportWritingModel';

export const caseKinds = ['entity', 'source', 'dossier', 'report', 'hypothesis'] as const;
export const libraryKinds = ['template', 'tool'] as const;
export const recordKinds = [...caseKinds, ...libraryKinds] as const;
export type CaseRecordKind = typeof caseKinds[number];
export type RecordKind = typeof recordKinds[number];
export type RefRole = 'related' | 'support' | 'contradict';
export type RecordReference = { id: string; role: RefRole };
export type BlockKind = 'heading' | 'markdown' | 'divider' | 'source' | 'image' | 'file' | 'graph';
export type DocBlock = { id: string; kind: BlockKind; level: 1 | 2 | 3; text: string; ref?: string };
export type DocumentLayout = {
  theme: 'paper' | 'editorial' | 'dark'; font: 'sans' | 'serif'; textSize: 'standard' | 'compact' | 'large'; headingSize: 'standard' | 'compact' | 'large';
  margin: 'standard' | 'wide' | 'narrow'; width: 'standard' | 'wide' | 'narrow'; spacing: 'normal' | 'relaxed' | 'tight'; numbering: boolean;
  header: string; footer: string;
};
export type RecordDraft = {
  title: string; description: string; folder: string; favorite: boolean; tags: string; fields: Record<string, string>;
  attributes: { name: string; value: string }[]; refs: RecordReference[]; files: string[]; blocks: DocBlock[]; layout: DocumentLayout; revision?: number;
  sheet?: ReportSheet;
  flow?: JSONContent;
};
export type WorkspaceRecord = RecordDraft & {
  id: string; caseId: string | null; kind: RecordKind; revision: number; createdAt: string; updatedAt: string; deletedAt: string | null;
};
export type SearchResult = { kind: RecordKind | 'case' | 'graph'; id: string; caseId: string | null; title: string; caseTitle: string; updatedAt: string };
export type DocumentFormat = 'pdf' | 'html' | 'markdown';

export const hypothesisStatuses = ['Unverified', 'Investigating', 'Supported', 'Contradicted', 'Confirmed', 'Rejected'];
export const hypothesisStatusLabels: Record<string, string> = {
  Unverified: 'Not confirmed', Investigating: 'Under review', Supported: 'Supported',
  Contradicted: 'Contradicted', Confirmed: 'Confirmed', Rejected: 'Refuted',
};
export const isRecordKind = (route: string): route is RecordKind => recordKinds.some((kind) => kind === route);
export const isLibraryKind = (kind: RecordKind) => kind === 'template' || kind === 'tool';
export const usesBlocks = (kind: RecordKind) => kind === 'dossier' || kind === 'report' || kind === 'template';
export const defaultLayout: DocumentLayout = { theme: 'paper', font: 'sans', textSize: 'standard', headingSize: 'standard',
  margin: 'standard', width: 'standard', spacing: 'normal', numbering: true, header: '', footer: '' };

type Field = { key: string; label: string; multiline?: boolean; options?: readonly string[]; input?: 'date' | 'url'; placeholder?: string };
export const sections: Record<RecordKind, { name: string; singular: string; detail: string; fields: Field[] }> = {
  entity: { name: 'Entity Database', singular: 'entity', detail: 'People, organizations, identifiers and their connections.', fields: [
    { key: 'category', label: 'Entity type', options: ['Person', 'Organization', 'Username', 'Email', 'Phone Number', 'Domain', 'IP Address', 'Social Account', 'Crypto Wallet', 'Transaction', 'Location', 'Document', 'Event', 'Other'] },
    { key: 'notes', label: 'Research notes', multiline: true },
  ] },
  source: { name: 'Sources', singular: 'source', detail: 'Record where evidence came from and verify local files.', fields: [
    { key: 'category', label: 'Source type', options: ['URL', 'Screenshot', 'Document', 'Archive', 'Public Record', 'Social Media Post', 'Local File', 'Investigator Note', 'Other'] },
    { key: 'url', label: 'Web address', input: 'url', placeholder: 'https://…' }, { key: 'collected', label: 'Date collected', input: 'date' },
    { key: 'published', label: 'Original publication date', input: 'date' }, { key: 'confidence', label: 'Assessed reliability', options: ['Unassessed', 'Low', 'Medium', 'High'] },
    { key: 'notes', label: 'Source notes', multiline: true },
  ] },
  dossier: { name: 'Dossiers', singular: 'dossier', detail: 'Build a documented profile with sources, files and graphs.', fields: [] },
  report: { name: 'Reports', singular: 'report', detail: 'Organize findings and publish a local report.', fields: [{ key: 'subtitle', label: 'Subtitle' }] },
  hypothesis: { name: 'Hypotheses', singular: 'hypothesis', detail: 'Track what supports and contradicts each line of inquiry.', fields: [
    { key: 'status', label: 'Status', options: hypothesisStatuses },
    { key: 'confidence', label: 'Confidence', options: ['Unassessed', 'Low', 'Medium', 'High'] },
    { key: 'reasoning', label: 'Why this idea came up', multiline: true },
    { key: 'sources', label: 'Sources and links', multiline: true, placeholder: 'Add links, citations or notes about your sources…' },
    { key: 'supporting', label: 'Supporting observations', multiline: true }, { key: 'contradicting', label: 'Contradicting observations', multiline: true },
    { key: 'next', label: 'Next steps', multiline: true },
  ] },
  template: { name: 'Templates', singular: 'template', detail: 'Save reusable structures for cases and documents.', fields: [
    { key: 'target', label: 'Template for', options: ['dossier', 'report', 'investigation', 'hypothesis'] }, { key: 'subtitle', label: 'Subtitle' },
  ] },
  tool: { name: 'Tool Catalog', singular: 'tool', detail: 'Keep useful tools, websites and command snippets together.', fields: [
    { key: 'type', label: 'Tool type', options: ['Website', 'CLI Tool', 'Desktop Application', 'GitHub Repository', 'API', 'Other'] },
    { key: 'category', label: 'Category', placeholder: 'e.g. Mapping or documentation' }, { key: 'url', label: 'Web address', input: 'url', placeholder: 'https://…' },
    { key: 'command', label: 'Command snippet', multiline: true }, { key: 'notes', label: 'Notes', multiline: true },
  ] },
};

export const newBlock = (kind: BlockKind = 'markdown', text = '', ref?: string): DocBlock => ({ id: crypto.randomUUID(), kind, text, level: 2, ...(ref ? { ref } : {}) });
export const heading = (text: string): DocBlock => newBlock('heading', text);

export function defaultDraft(kind: RecordKind): RecordDraft {
  const fields = Object.fromEntries(sections[kind].fields.map(({ key, options }) => [key, options?.[0] ?? '']));
  if (kind === 'source') {
    const local = new Date();
    fields.collected = [local.getFullYear(), `${local.getMonth() + 1}`.padStart(2, '0'), `${local.getDate()}`.padStart(2, '0')].join('-');
  }
  if (kind === 'report') fields.reportMode = 'flow';
  return { title: '', description: '', folder: '', tags: '', favorite: false, fields, attributes: [], refs: [], files: [],
    blocks: usesBlocks(kind) ? [newBlock()] : [], layout: { ...defaultLayout }, ...(kind === 'report' ? { flow: emptyWriting() } : {}) };
}

export type BuiltInTemplate = { id: string; title: string; target: 'dossier' | 'report' | 'hypothesis' | 'investigation'; sections: readonly string[]; description?: string; workflow?: string };

const dossierSections = ['General information', 'Registry and government sources', 'Employment or commercial activity', 'Digital traces'] as const;
export const builtInDossierTemplates: readonly BuiltInTemplate[] = [
  { id: 'informational', title: 'Informational dossier', target: 'dossier', sections: dossierSections,
    description: 'A surface summary of data about the subject, without analysis or verification of its objectivity. Useful for a beneficiary who already knows the subject and can make correlations and assess objectivity independently.',
    workflow: 'Initial data → Source → Findings' },
  { id: 'operational', title: 'Operational dossier', target: 'dossier', sections: dossierSections,
    description: 'Verification of the objectivity of data about the subject. This classic OSINT dossier combines information gathering, analysis and confirmation of objectivity. Useful for any beneficiary seeking information about the subject.',
    workflow: 'Initial data ↔ Sources ↔ Findings' },
  { id: 'intelligence', title: 'Intelligence dossier', target: 'dossier', sections: dossierSections,
    description: 'Verification of the objectivity of information about the subject through social engineering or HUMINT. Combines an operational dossier with verbal confirmation of the objectivity of the available data.',
    workflow: 'Initial data → Sources + Verbal confirmation → Findings' },
];

export const builtInTemplates: readonly BuiltInTemplate[] = [
  ...builtInDossierTemplates,
  { id: 'person', title: 'Person dossier', target: 'dossier', sections: ['Subject overview', 'Identifiers', 'Digital footprint', 'Connections', 'Timeline', 'Evidence', 'Assessment'] },
  { id: 'company', title: 'Organization dossier', target: 'dossier', sections: ['Overview', 'Registration details', 'Ownership and activity', 'Timeline', 'Sources', 'Open questions'] },
  { id: 'general', title: 'Investigation report', target: 'report', sections: ['Executive summary', 'Background', 'Methodology', 'Findings', 'Evidence', 'Timeline', 'Conclusions', 'Recommendations'] },
  { id: 'review', title: 'Evidence assessment', target: 'hypothesis', sections: ['Reasoning', 'Supporting observations', 'Contradicting observations', 'Next steps'] },
  { id: 'website', title: 'Website investigation', target: 'investigation', sections: ['Scope and questions', 'Known identifiers', 'Sources to collect', 'Deliverables'] },
];
