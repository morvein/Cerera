import { randomUUID } from 'node:crypto';
import { boardUrl } from './board-assets.mjs';
import { transaction } from './database.mjs';
import { InputError } from './investigations.mjs';
import { normalizeSheet, sheetImageIds, sheetText } from './report-sheet.mjs';
import { flowImageIds, flowText, normalizeFlow } from './report-flow.mjs';
import { normalizeSystematisation, normalizeSystematisationSchema } from './systematisation.mjs';
import { systematisationFlow } from './systematisation-document.mjs';
import { hypothesisFlow } from './hypothesis-document.mjs';
import { dossierFlow } from './dossier-document.mjs';

export const caseKinds = ['entity', 'source', 'dossier', 'report', 'hypothesis'];
export const libraryKinds = ['template', 'tool'];
const allKinds = new Set([...caseKinds, ...libraryKinds]);
const textBlocks = new Set(['heading', 'markdown']);
const referenceBlocks = new Set(['source', 'image', 'file', 'graph']);
const refRoles = new Set(['related', 'support', 'contradict']);
const statuses = ['Unverified', 'Investigating', 'Supported', 'Contradicted', 'Confirmed', 'Rejected'];
const templateTargets = ['dossier', 'report', 'investigation', 'hypothesis'];

const fieldNames = {
  entity: ['category', 'notes'], source: ['category', 'url', 'collected', 'published', 'confidence', 'notes'],
  dossier: ['sysTemplate', 'sysData', 'sysSchema'], report: ['subtitle', 'reportMode', 'reportStyle'], hypothesis: ['status', 'confidence', 'reasoning', 'sources', 'supporting', 'contradicting', 'next'],
  template: ['target', 'subtitle', 'sysSchema'], tool: ['category', 'type', 'url', 'command', 'notes'],
};

const documentKinds = new Set(['dossier', 'report', 'template']);
const bookmarksSetting = 'report-bookmarks';
const bookmarksScope = `settings:${bookmarksSetting}`;

const boundedText = (value, limit, field, required = false) => {
  if (value == null && !required) return '';
  if (typeof value !== 'string' || value.length > limit || (required && !value.trim())) throw new InputError(`Enter a valid ${field} (up to ${limit} characters).`);
  return value.trim();
};

export function recordId(value) {
  if (typeof value !== 'string' || !/^[\w-]{1,64}$/.test(value)) throw new InputError('Invalid workspace record identifier.');
  return value;
}

function array(value, max) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > max) throw new InputError('This record contains too many items.');
  return value;
}

export function documentLayout(input) {
  const oneOf = (value, options) => options.includes(value) ? value : options[0];
  return {
    theme: oneOf(input?.theme, ['paper', 'editorial', 'dark']), font: oneOf(input?.font, ['sans', 'serif']),
    textSize: oneOf(input?.textSize, ['standard', 'large', 'compact']), headingSize: oneOf(input?.headingSize, ['standard', 'large', 'compact']),
    margin: oneOf(input?.margin, ['standard', 'wide', 'narrow']), width: oneOf(input?.width, ['standard', 'narrow', 'wide']),
    spacing: oneOf(input?.spacing, ['normal', 'relaxed', 'tight']), numbering: input?.numbering !== false,
    header: boundedText(input?.header, 100, 'page header'), footer: boundedText(input?.footer, 100, 'page footer'),
  };
}

function normalizeBlocks(input, library) {
  const ids = new Set();
  return array(input, 180).map((block) => {
    const id = recordId(block?.id);
    if (ids.has(id)) throw new InputError('This document contains a duplicate block.');
    ids.add(id);
    if (!textBlocks.has(block.kind) && block.kind !== 'divider' && !referenceBlocks.has(block.kind)) throw new InputError('Choose a valid document block.');
    if (library && referenceBlocks.has(block.kind)) throw new InputError('Templates use reusable text blocks. Add case references in the copied document.');
    const text = boundedText(block.text, 28000, 'block text');
    return { id, kind: block.kind, text: block.kind === 'markdown' ? block.text ?? '' : text,
      level: [1, 2, 3].includes(block.level) ? block.level : 2,
      ...(referenceBlocks.has(block.kind) ? { ref: recordId(block.ref) } : {}) };
  });
}

export function normalizeRecord(caseId, kind, input) {
  const source = input ?? {};
  const fields = Object.fromEntries(fieldNames[kind].map((key) => {
    const value = boundedText(source.fields?.[key], key === 'sysData' ? 600_000 : key === 'sysSchema' ? 100_000 : key === 'url' ? 2048 : 8000, key);
    return [key, key === 'url' && value ? boardUrl(value) : value];
  }));
  if (fields.sysSchema) fields.sysSchema = normalizeSystematisationSchema(fields.sysSchema);
  if (kind === 'dossier' && fields.sysTemplate) fields.sysData = normalizeSystematisation(fields.sysTemplate, fields.sysData, fields.sysSchema);
  else if (kind === 'dossier' && fields.sysSchema) throw new InputError('The card type does not match its saved structure.');
  if (kind === 'hypothesis' && !statuses.includes(fields.status)) fields.status = statuses[0];
  if (kind === 'template' && !templateTargets.includes(fields.target)) fields.target = templateTargets[0];
  const sheet = kind === 'report' ? normalizeSheet(source.sheet, recordId) : undefined;
  const flow = kind === 'report' ? normalizeFlow(source.flow, recordId) : undefined;
  for (const key of ['collected', 'published']) {
    if (fields[key]) {
      const value = fields[key];
      const timestamp = Date.parse(value);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== value) {
        throw new InputError('Enter a valid source date.');
      }
    }
  }
  const tags = boundedText(source.tags, 300, 'tags');
  const attributes = kind === 'entity' ? array(source.attributes, 60).map(({ name, value }) => ({
    name: boundedText(name, 80, 'attribute name', true), value: boundedText(value, 1200, 'attribute value'),
  })) : [];
  const refs = caseId ? array(source.refs, 90).map((ref) => ({ id: recordId(ref.id), role: refRoles.has(ref.role) ? ref.role : 'related' })) : [];
  if (new Set(refs.map(({ id }) => id)).size !== refs.length) throw new InputError('Link each record only once.');
  return {
    title: boundedText(source.title, 140, 'title', true), description: boundedText(source.description, 8000, 'description'),
    folder: boundedText(source.folder, 80, 'folder name'), favorite: source.favorite === true, tags, fields, attributes, refs,
    files: caseId ? [...new Set(array(source.files, 50).map(recordId))] : [],
    blocks: documentKinds.has(kind) ? normalizeBlocks(source.blocks, !caseId) : [], layout: documentLayout(source.layout),
    ...(sheet ? { sheet } : {}),
    ...(flow ? { flow } : {}),
  };
}

export class WorkspaceRecords {
  constructor(cases, graphs) {
    this.cases = cases;
    this.graphs = graphs;
    this.db = cases.db;
  }

  scope(caseId, kind) {
    if (kind !== undefined && (!allKinds.has(kind) || (caseId === null) !== libraryKinds.includes(kind))) {
      throw new InputError('Choose a valid section for this investigation.');
    }
    return caseId === null ? null : this.graphs.ensureCase(caseId);
  }

  decode(row) { return this.cases.decode(`workspace-record:${row.id}`, row.payload); }

  rawList(caseId) {
    return this.db.prepare('SELECT id, payload FROM workspace_records WHERE case_id IS ?').all(caseId).map((row) => this.decode(row));
  }

  list(caseId, kind) {
    const owner = this.scope(caseId, kind);
    if (!kind) return this.rawList(owner);
    return this.db.prepare('SELECT id, payload FROM workspace_records WHERE case_id IS ? AND kind = ?').all(owner, kind).map((row) => this.decode(row));
  }

  get(caseId, id) {
    const row = this.db.prepare('SELECT id, payload FROM workspace_records WHERE case_id IS ? AND id = ?').get(this.scope(caseId), recordId(id));
    if (!row) throw new InputError('Record not found in this workspace.');
    return this.decode(row);
  }

  counts(caseId) {
    const owner = this.scope(caseId);
    const counts = Object.fromEntries(caseKinds.map((kind) => [kind, 0]));
    // Old vaults acquire encrypted summaries once, without loading report bodies on every open.
    const missing = this.db.prepare('SELECT id, payload FROM workspace_records WHERE case_id IS ? AND summary IS NULL').all(owner);
    if (missing.length) transaction(this.db, () => {
      const update = this.db.prepare('UPDATE workspace_records SET summary = ? WHERE id = ?');
      for (const row of missing) update.run(this.summary(this.decode(row)), row.id);
    });
    for (const row of this.db.prepare('SELECT id, kind, summary FROM workspace_records WHERE case_id IS ?').all(owner)) {
      const summary = this.cases.decode(`workspace-record-summary:${row.id}`, row.summary);
      if (!summary.deletedAt && Object.hasOwn(counts, row.kind)) counts[row.kind]++;
    }
    return counts;
  }

  reportBookmarks() {
    const row = this.db.prepare('SELECT payload FROM settings WHERE id = ?').get(bookmarksSetting);
    return row ? this.cases.decode(bookmarksScope, row.payload) : [];
  }

  writeReportBookmarks(bookmarks) {
    this.db.prepare('INSERT OR REPLACE INTO settings VALUES (?, ?)')
      .run(bookmarksSetting, this.cases.encode(bookmarksScope, bookmarks));
  }

  setReportBookmark(caseId, id, enabled) {
    recordId(caseId);
    recordId(id);
    if (typeof enabled !== 'boolean') throw new InputError('Choose whether to bookmark this report.');
    const bookmarks = this.reportBookmarks();
    const index = bookmarks.findIndex((entry) => entry.caseId === caseId && entry.id === id);
    if ((index >= 0) === enabled) return bookmarks;
    if (enabled) {
      const report = this.get(caseId, id);
      if (report.kind !== 'report' || report.deletedAt) throw new InputError('В закладки можно добавить сохранённый отчёт.');
      bookmarks.push({ id, caseId, title: report.title });
    } else bookmarks.splice(index, 1);
    this.writeReportBookmarks(bookmarks);
    return bookmarks;
  }

  summary(item) {
    return this.cases.encode(`workspace-record-summary:${item.id}`, { deletedAt: item.deletedAt });
  }

  insert(item) {
    this.db.prepare(`INSERT INTO workspace_records (id, case_id, kind, payload, summary) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, summary = excluded.summary`)
      .run(item.id, item.caseId, item.kind, this.cases.encode(`workspace-record:${item.id}`, item), this.summary(item));
  }

  validateLinks(owner, item) {
    for (const ref of item.refs) {
      if (ref.id === item.id) throw new InputError('A record cannot link to itself.');
      this.get(owner, ref.id);
    }
    for (const id of item.files) this.graphs.assets.metadata(owner, id);
    for (const id of [...new Set([...sheetImageIds(item.sheet), ...flowImageIds(item.flow)])]) {
      if (!this.graphs.assets.metadata(owner, id).mime.startsWith('image/')) throw new InputError('Choose an image file for the report.');
    }
    for (const block of item.blocks) {
      if (block.kind === 'source' && this.get(owner, block.ref).kind !== 'source') throw new InputError('Choose a valid source for the reference block.');
      if (block.kind === 'graph') this.graphs.get(owner, block.ref);
      if (block.kind === 'file' || block.kind === 'image') {
        const file = this.graphs.assets.metadata(owner, block.ref);
        if (block.kind === 'image' && !file.mime.startsWith('image/')) throw new InputError('Choose an image file for this block.');
      }
    }
  }

  save(caseId, kind, id, input, prepare) {
    const owner = this.scope(caseId, kind);
    const body = normalizeRecord(owner, kind, input);
    return transaction(this.db, () => {
      const prior = id == null ? null : this.get(owner, recordId(id));
      if (prior && (prior.kind !== kind || prior.deletedAt || prior.revision !== input?.revision)) throw new InputError('This record changed. Reopen it before saving.');
      const now = new Date().toISOString();
      const item = { ...body, id: prior?.id ?? randomUUID(), caseId: owner, kind,
        createdAt: prior?.createdAt ?? now, updatedAt: now, deletedAt: null, revision: (prior?.revision ?? -1) + 1 };
      prepare?.();
      this.validateLinks(owner, item);
      this.insert(item);
      if (kind === 'report' && prior && prior.title !== item.title) {
        const bookmarks = this.reportBookmarks();
        const bookmark = bookmarks.find((entry) => entry.caseId === owner && entry.id === item.id);
        if (bookmark) {
          bookmark.title = item.title;
          this.writeReportBookmarks(bookmarks);
        }
      }
      if (owner) this.cases.recordActivity(owner, prior ? 'recordUpdated' : 'recordCreated', item.title);
      return item;
    });
  }

  hypothesisDocument(caseId, source, language='ru') {
    return hypothesisFlow(source, this.list(caseId), source.files.map(id => this.graphs.assets.metadata(caseId, id)), language);
  }

  transferHypothesis(caseId, id, targetId = null, language='ru') {
    const source = this.get(caseId, id);
    if (source.deletedAt || source.kind !== 'hypothesis') throw new InputError('Choose a hypothesis to transfer.');
    const flow = this.hypothesisDocument(caseId, source, language);
    const refs = source.refs.filter(ref => !this.get(caseId, ref.id).deletedAt);
    if (targetId !== null) {
      const target = this.get(caseId, targetId);
      if (target.deletedAt || target.kind !== 'report' || target.fields.reportMode !== 'flow' || !target.flow) throw new InputError('Choose a writing report to append this document.');
      const known = new Set(target.refs.map(ref => ref.id));
      return this.save(caseId, 'report', target.id, { ...target,
        refs:[...target.refs, ...refs.filter(ref => !known.has(ref.id))], files:[...new Set([...target.files, ...source.files])],
        flow:{ type:'doc', content:[...target.flow.content, { type:'pageBreak' }, ...flow.content] } });
    }
    return this.save(caseId, 'report', null, { title:source.title, folder:source.folder, tags:source.tags, refs, files:source.files,
      fields:{ reportMode:'flow', reportStyle:'systematisation' }, flow, layout:{ ...source.layout, numbering:false, header:'', footer:'' } });
  }

  transferSystematisation(caseId, id, targetId = null, language='ru') {
    const source = this.get(caseId, id);
    if (source.deletedAt || source.kind !== 'dossier' || !source.fields.sysTemplate) throw new InputError('Choose a Systematisation document to transfer.');
    const flow = systematisationFlow(source,language);
    if (targetId !== null) {
      const target = this.get(caseId, targetId);
      if (target.deletedAt || target.kind !== 'report' || target.fields.reportMode !== 'flow' || !target.flow) throw new InputError('Choose a writing report to append this document.');
      return this.save(caseId, 'report', target.id, { ...target, flow:{ type:'doc', content:[...target.flow.content, { type:'pageBreak' }, ...flow.content] } });
    }
    return this.save(caseId, 'report', null, { title:source.title, folder:source.folder, tags:source.tags,
      fields:{ reportMode:'flow', reportStyle:'systematisation' }, flow, layout:{ ...source.layout, numbering:false, header:'', footer:'' } });
  }

  transferDossier(caseId, id, targetId = null, language = 'ru', diagrams = {}) {
    const source = this.get(caseId, id);
    if (source.deletedAt || source.kind !== 'dossier' || source.fields.sysTemplate) throw new InputError('Choose a dossier to transfer.');
    const target = targetId === null ? null : this.get(caseId, targetId);
    if (target && (target.deletedAt || target.kind !== 'report' || target.fields.reportMode !== 'flow' || !target.flow)) throw new InputError('Choose a writing report to append this document.');
    const snapshots = {}, uploads = [];
    for (const graphId of new Set(source.blocks.filter(block => block.kind === 'graph').map(block => block.ref))) {
      const graph = this.graphs.get(caseId, graphId), uri = diagrams?.[graphId];
      if (uri === undefined) continue;
      if (typeof uri !== 'string' || uri.length > 22_000_000 || !/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(uri)) throw new InputError('Choose a valid graph image.');
      const assetId = randomUUID(); snapshots[graphId] = assetId;
      uploads.push({ id: assetId, name: `${graph.title}.png`, data: Buffer.from(uri.slice(22), 'base64') });
    }
    const flow = dossierFlow(source, this.list(caseId), this.graphs.assets, this.graphs, snapshots, language);
    const refs = source.refs.filter(ref => !this.get(caseId, ref.id).deletedAt);
    const known = new Set(refs.map(ref => ref.id));
    for (const block of source.blocks) if (block.kind === 'source' && !known.has(block.ref) && !this.get(caseId, block.ref).deletedAt) {
      refs.push({ id: block.ref, role: 'related' }); known.add(block.ref);
    }
    const files = [...new Set([...source.files, ...source.blocks.filter(block => block.kind === 'file').map(block => block.ref)])];
    const input = target ? { ...target,
      refs: [...target.refs, ...refs.filter(ref => !target.refs.some(existing => existing.id === ref.id))],
      files: [...new Set([...target.files, ...files])],
      flow: { type: 'doc', content: [...target.flow.content, { type: 'pageBreak' }, ...flow.content] },
    } : { title: source.title, folder: source.folder, tags: source.tags, refs, files, flow,
      fields: { reportMode: 'flow', reportStyle: 'systematisation' }, layout: source.layout };
    return this.save(caseId, 'report', target?.id ?? null, input, () => {
      for (const upload of uploads) this.graphs.assets.insert(caseId, upload, upload.id);
    });
  }

  change(caseId, id, action) {
    const item = this.get(caseId, id);
    if (action === 'duplicate') return this.save(caseId, item.kind, null, { ...item, title: `${item.title.slice(0, 133)} (copy)` });
    if (!['delete', 'restore'].includes(action)) throw new InputError('Choose a valid record action.');
    return transaction(this.db, () => {
      const now = new Date().toISOString();
      const changed = { ...item, deletedAt: action === 'delete' ? now : null, updatedAt: now, revision: item.revision + 1 };
      this.insert(changed);
      if (caseId) this.cases.recordActivity(caseId, action === 'delete' ? 'recordDeleted' : 'recordRestored', changed.title);
      return changed;
    });
  }

  renameFolder(caseId, kind, former, replacement) {
    const from = boundedText(former, 80, 'folder name', true);
    const to = boundedText(replacement, 80, 'folder name', true);
    const items = this.list(caseId, kind).filter((item) => item.folder === from);
    return transaction(this.db, () => {
      for (const item of items) this.insert({ ...item, folder: to, revision: item.revision + 1 });
      return items.length;
    });
  }

  search(raw, caseId = null) {
    const query = boundedText(raw, 160, 'search phrase').toLocaleLowerCase();
    if (!query) return [];
    const cases = this.cases.listAvailable().filter((item) => !caseId || item.id === caseId);
    const results = [];
    const includes = (text) => text.toLocaleLowerCase().includes(query);
    for (const item of cases) {
      if (includes(`${item.title}\n${item.description}`)) results.push({ kind: 'case', id: item.id, caseId: item.id, title: item.title, caseTitle: '', updatedAt: item.updatedAt });
      for (const graph of this.graphs.list(item.id)) {
        if (includes(graph.title)) results.push({ kind: 'graph', id: graph.id, caseId: item.id, title: graph.title, caseTitle: item.title, updatedAt: graph.updatedAt });
      }
      this.searchEntries(results, this.rawList(item.id), item.title, includes);
    }
    if (!caseId) this.searchEntries(results, this.rawList(null), '', includes);
    return results.sort((a, b) => Number(includes(b.title)) - Number(includes(a.title)) || b.updatedAt.localeCompare(a.updatedAt)).slice(0, 60);
  }

  searchEntries(results, entries, caseTitle, includes) {
    for (const item of entries) {
      if (item.deletedAt) continue;
      const text = [item.title, item.description, item.tags, item.folder, ...Object.values(item.fields),
        ...item.attributes.flatMap(({ name, value }) => [name, value]), ...item.blocks.map((block) => block.text), ...sheetText(item.sheet), ...flowText(item.flow)].join('\n');
      if (includes(text)) results.push({ kind: item.kind, id: item.id, caseId: item.caseId, title: item.title, caseTitle, updatedAt: item.updatedAt });
    }
  }
}
