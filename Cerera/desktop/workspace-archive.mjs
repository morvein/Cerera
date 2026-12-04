import { randomBytes, randomUUID } from 'node:crypto';
import { maxBoardFileSize } from './board-assets.mjs';
import { passwordKey, seal, unseal } from './crypto.mjs';
import { transaction } from './database.mjs';
import { normalizeGraphSnapshot } from './graphs.mjs';
import { InputError, organization } from './investigations.mjs';
import { caseKinds, libraryKinds, normalizeRecord, recordId } from './workspace-records.mjs';
import { remapSheetImages } from './report-sheet.mjs';
import { remapFlowImages } from './report-flow.mjs';

export const maxArchiveSize = 160 * 1024 * 1024;
const backupHeader = Buffer.from('CERERA-BACKUP-1\n');
const backupContext = 'cerera:workspace-backup:v1';
const activityActions = new Set(['created', 'updated', 'duplicated', 'deleted', 'restored', 'graphCreated', 'graphRenamed',
  'recordCreated', 'recordUpdated', 'recordDeleted', 'recordRestored', 'caseImported']);
const idList = (value, max) => {
  if (!Array.isArray(value) || value.length > max) throw new InputError('The archive contains an invalid collection.');
  return value;
};

function newIds(items) {
  const map = new Map();
  for (const item of items) {
    const id = recordId(item?.id);
    if (map.has(id)) throw new InputError('The archive contains duplicate identifiers.');
    map.set(id, randomUUID());
  }
  return map;
}

function remap(map, old) {
  const id = map.get(recordId(old));
  if (!id) throw new InputError('The archive contains a reference to a missing item.');
  return id;
}

function archiveBytes(value) {
  const bytes = Buffer.from(JSON.stringify(value));
  requireArchiveBudget(bytes.length);
  return bytes;
}

function requireArchiveBudget(size) {
  if (size > maxArchiveSize - 128) throw new InputError('This archive exceeds the 160 MB size limit. Export smaller cases separately.');
}

function checkAttachments(graphs, cases) {
  let bytes = 0;
  for (const { id } of cases) {
    for (const file of graphs.assets.rawList(id)) {
      bytes += Math.ceil(file.size / 3) * 4;
      requireArchiveBudget(bytes);
    }
  }
}

function parse(bytes) {
  try { return JSON.parse(bytes.toString('utf8')); }
  catch { throw new InputError('This file is not a valid Cerera archive.'); }
}

function requireVersion(value, type) {
  if (value?.format !== `cerera-${type}` || value.version !== 1) throw new InputError('This Cerera archive format or version is unsupported.');
  return value;
}

function verifyPassword(password) {
  if (typeof password !== 'string' || password.length < 10 || password.length > 128) throw new InputError('Use a backup password of 10–128 characters.');
}

function caseContent(graphs, id, binary = false) {
  const item = graphs.cases.get(id);
  const assets = graphs.assets.rawList(item.id).map((file) => {
    const { data } = graphs.assets.rawGet(item.id, file.id);
    return binary ? { ...file, data } : { ...file, base64: data.toString('base64') };
  });
  return { item, graphs: graphs.rawList(item.id), records: graphs.records.rawList(item.id), assets,
    ...(!binary ? { activity: graphs.cases.activityLog(item.id) } : {}) };
}

export function exportCase(graphs, id) {
  const children = graphs.cases.descendants(id);
  checkAttachments(graphs, [graphs.cases.get(id), ...children]);
  return archiveBytes({ format: 'cerera-case', version: 1, ...caseContent(graphs, id),
    subcases: children.map(item => caseContent(graphs, item.id)) });
}

export function copyCaseResources(graphs, source, target) {
  restoreResources(graphs, target, caseContent(graphs, source, true));
}

export function importCase(graphs, bytes) {
  const bundle = requireVersion(parse(bytes), 'case');
  return transaction(graphs.db, () => restoreCaseTree(graphs, [bundle, ...idList(bundle.subcases ?? [], 2000)], false, true)[0]);
}

export async function createBackup(graphs, password) {
  verifyPassword(password);
  const items = graphs.cases.list();
  checkAttachments(graphs, items);
  const cases = items.map((item) => caseContent(graphs, item.id));
  const bytes = archiveBytes({ format: 'cerera-workspace', version: 1, cases, library: graphs.records.rawList(null) });
  const salt = randomBytes(16);
  const key = await passwordKey(password, salt);
  try { return Buffer.concat([backupHeader, salt, seal(key, backupContext, bytes)]); }
  finally { key.fill(0); bytes.fill(0); }
}

export async function restoreBackup(graphs, bytes, password) {
  verifyPassword(password);
  if (bytes.length < backupHeader.length + 45 || !bytes.subarray(0, backupHeader.length).equals(backupHeader)) {
    throw new InputError('This file is not a supported Cerera backup.');
  }
  const payload = backupHeader.length + 16;
  const key = await passwordKey(password, bytes.subarray(backupHeader.length, payload));
  let data;
  try { data = unseal(key, backupContext, bytes.subarray(payload)); }
  catch { throw new InputError('The backup password is incorrect or the file is damaged.'); }
  finally { key.fill(0); }
  let bundle;
  try { bundle = requireVersion(parse(data), 'workspace'); }
  finally { data.fill(0); }
  return transaction(graphs.db, () => {
    const cases = restoreCaseTree(graphs, idList(bundle.cases, 2000), true);
    const library = idList(bundle.library, 10000);
    for (const item of library) insertRecord(graphs, item, null, randomUUID());
    return { cases, library: library.length };
  });
}

function restoreCase(graphs, bundle, preserveTrash) {
  if (!bundle?.item || typeof bundle.item.title !== 'string' || typeof bundle.item.description !== 'string') throw new InputError('The archive has invalid investigation details.');
  const item = graphs.cases.newItem({ ...bundle.item, parentId: null });
  if (['active', 'completed', 'archived'].includes(bundle.item.status)) item.status = bundle.item.status;
  if (validTimestamp(bundle.item.createdAt)) item.createdAt = bundle.item.createdAt;
  graphs.cases.insert(item);
  restoreResources(graphs, item.id, bundle);
  for (const event of idList(bundle.activity ?? [], 100000)) {
    if (!activityActions.has(event?.action) || !validTimestamp(event.timestamp)
      || (event.title !== undefined && (typeof event.title !== 'string' || event.title.length > 140))) {
      throw new InputError('The archive contains an invalid activity entry.');
    }
    graphs.cases.insertActivity(item.id, { action: event.action, timestamp: event.timestamp, ...(event.title ? { title: event.title } : {}) });
  }
  graphs.cases.recordActivity(item.id, 'caseImported');
  if (preserveTrash && bundle.item.deletedAt) { item.deletedAt = new Date().toISOString(); graphs.cases.insert(item); }
  return item;
}

function validTimestamp(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) && Number.isFinite(Date.parse(value));
}

function restoreCaseTree(graphs, entries, preserveTrash, standalone = false) {
  const ids = newIds(entries.map(entry => entry?.item));
  const items = entries.map((entry, index) => restoreCase(graphs, entry, preserveTrash || (standalone && index > 0)));
  entries.forEach((entry, index) => ids.set(entry.item.id, items[index].id));
  entries.forEach((entry, index) => {
    const parent = standalone && index === 0 ? null : entry.item.parentId;
    if (parent != null) items[index].parentId = remap(ids, parent);
    if (Number.isFinite(entry.item.x) && Number.isFinite(entry.item.y)) {
      items[index].x = Math.min(94, Math.max(6, entry.item.x));
      items[index].y = Math.min(91, Math.max(9, entry.item.y));
    }
    graphs.cases.insert(items[index]);
  });
  const byId = new Map(items.map(item => [item.id, item]));
  for (const item of items) {
    const seen = new Set();
    for (let current = item; current; current = byId.get(current.parentId)) {
      if (seen.has(current.id)) throw new InputError('Invalid case hierarchy.');
      seen.add(current.id);
    }
    if (standalone && item !== items[0] && !seen.has(items[0].id)) throw new InputError('Invalid parent case.');
  }
  return items;
}

function insertRecord(graphs, saved, caseId, id) {
  if (!(caseId ? caseKinds : libraryKinds).includes(saved?.kind)) throw new InputError('The archive has an invalid record type.');
  const body = normalizeRecord(caseId, saved.kind, saved);
  const now = new Date().toISOString();
  const item = { ...body, id, caseId, kind: saved.kind, revision: 0,
    createdAt: validTimestamp(saved.createdAt) ? saved.createdAt : now,
    updatedAt: validTimestamp(saved.updatedAt) ? saved.updatedAt : now, deletedAt: saved.deletedAt ? now : null };
  graphs.records.insert(item);
  return item;
}

function decodeAsset(file) {
  if (Buffer.isBuffer(file.data)) return file.data;
  if (typeof file.base64 !== 'string' || file.base64.length > Math.ceil(maxBoardFileSize / 3) * 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(file.base64) || file.base64.length % 4 !== 0) {
    throw new InputError('The archive contains an invalid attachment.');
  }
  return Buffer.from(file.base64, 'base64');
}

function restoreResources(graphs, caseId, bundle) {
  const incomingGraphs = idList(bundle.graphs, 1000);
  const incomingRecords = idList(bundle.records, 10000);
  const incomingFiles = idList(bundle.assets, 2000);
  const graphIds = newIds(incomingGraphs);
  const recordIds = newIds(incomingRecords);
  const fileIds = newIds(incomingFiles);

  for (const file of incomingFiles) graphs.assets.insert(caseId, { ...file, data: decodeAsset(file) }, fileIds.get(file.id));
  const items = incomingRecords.map((record) => {
    const clean = normalizeRecord(caseId, caseKinds.includes(record.kind) ? record.kind : 'entity', record);
    const blocks = clean.blocks.map((block) => {
      if (!block.ref) return block;
      const ids = block.kind === 'graph' ? graphIds : block.kind === 'source' ? recordIds : fileIds;
      return { ...block, ref: remap(ids, block.ref) };
    });
    return insertRecord(graphs, { ...record, ...clean, blocks,
      sheet: remapSheetImages(clean.sheet, (id) => remap(fileIds, id)),
      flow: remapFlowImages(clean.flow, (id) => remap(fileIds, id)),
      refs: clean.refs.map((ref) => ({ ...ref, id: remap(recordIds, ref.id) })), files: clean.files.map((id) => remap(fileIds, id)),
    }, caseId, recordIds.get(record.id));
  });
  for (const graph of incomingGraphs) {
    if (typeof graph.title !== 'string' || !graph.title.trim() || graph.title.length > 100) throw new InputError('The archive has an invalid graph name.');
    const input = normalizeGraphSnapshot(graph.snapshot);
    const nodes = input.nodes.map((node) => ({ ...node,
      ...(node.assetId ? { assetId: remap(fileIds, node.assetId) } : {}),
      ...(node.entityId ? { entityId: remap(recordIds, node.entityId) } : {}),
      ...(node.sourceIds ? { sourceIds: node.sourceIds.map((id) => remap(recordIds, id)) } : {}),
    }));
    const snapshot = { ...input, nodes };
    graphs.validateResources(caseId, snapshot);
    graphs.insert(caseId, { id: graphIds.get(graph.id), title: graph.title, updatedAt: new Date().toISOString(),
      nodeCount: nodes.filter((node) => node.kind !== 'frame' && node.kind !== 'group').length, connectionCount: snapshot.edges.length, ...organization(graph),
    }, snapshot);
  }
  for (const item of items) graphs.records.validateLinks(caseId, item);
}
