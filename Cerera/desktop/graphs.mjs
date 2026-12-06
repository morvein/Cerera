import { randomUUID } from 'node:crypto';
import { BoardAssets, boardUrl } from './board-assets.mjs';
import { transaction } from './database.mjs';
import { InputError, organization } from './investigations.mjs';
import { WorkspaceRecords } from './workspace-records.mjs';
import textConfiguration from './board-text.json' with { type: 'json' };
import { normalizeTextRanges } from './board-text-ranges.mjs';

const containerKinds = new Set(['frame', 'group']);
const boardKinds = new Set(['sticky', 'shape', 'ink']);
const mediaKinds = new Set(['image', 'file', 'link']);
const nodeKinds = new Set(['label', 'entity', ...containerKinds, ...boardKinds, ...mediaKinds]);
const shapes = new Set(['rectangle', 'ellipse', 'diamond']);
const tones = new Set(['slate', 'sand', 'mint', 'lilac', 'clay']);
const styles = new Set(['orthogonal', 'straight', 'curved']);
const directions = new Set(['forward', 'reverse', 'both', 'none']);

export function normalizeConnectionAppearance(input) {
  if (!styles.has(input?.style) || !directions.has(input?.direction) || typeof input?.dashed !== 'boolean') {
    throw new InputError('Invalid graph connection.');
  }
  return { style: input.style, direction: input.direction, dashed: input.dashed, strokeWidth: number(input.strokeWidth, .5, 12) };
}

function text(value, max, field, required = false, preserve = false) {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) {
    throw new InputError(`Enter a valid ${field} (up to ${max} characters).`);
  }
  return preserve ? value : value.trim();
}

function number(value, min, max) {
  if (!Number.isFinite(value) || value < min || value > max) throw new InputError('Invalid graph coordinates or size.');
  return value;
}

function point(value) {
  return { x: number(value?.x, -1e7, 1e7), y: number(value?.y, -1e7, 1e7) };
}

function graphId(value) {
  if (typeof value !== 'string' || !/^[\w-]{1,64}$/.test(value)) throw new InputError('Invalid graph identifier.');
  return value;
}

export function normalizeTextStyle(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new InputError('Invalid text formatting.');
  const style = { ...textConfiguration.defaults, ...value };
  if (!textConfiguration.fonts.includes(style.fontFamily) || !['left', 'center', 'right'].includes(style.align)
    || ['bold', 'italic', 'underline'].some(key => typeof style[key] !== 'boolean')
    || !(style.color === 'auto' || /^#[0-9a-f]{6}$/i.test(style.color))
    || !(style.highlight === 'none' || /^#[0-9a-f]{6}$/i.test(style.highlight))) throw new InputError('Invalid text formatting.');
  return { fontFamily: style.fontFamily, fontSize: number(style.fontSize, 8, 144), bold: style.bold, italic: style.italic, underline: style.underline,
    align: style.align, lineHeight: number(style.lineHeight, 1, 3), color: style.color, highlight: style.highlight };
}

export function normalizeGraphSnapshot(snapshot) {
  const { nodes, edges, viewport } = snapshot ?? {};
  if (!Array.isArray(nodes) || !Array.isArray(edges) || nodes.length > 1000 || edges.length > 4000) {
    throw new InputError('A graph supports up to 1,000 nodes and 4,000 connections.');
  }
  const byId = new Map();
  const safeNodes = nodes.map((node) => {
    const id = graphId(node?.id);
    if (byId.has(id) || !nodeKinds.has(node.kind)) throw new InputError('Invalid or duplicate graph node.');
    const result = {
      id, kind: node.kind, position: point(node.position),
      label: node.kind === 'ink' ? '' : text(node.label, node.kind === 'label' ? 12000 : node.kind === 'sticky' ? 620 : 100, 'node name', !boardKinds.has(node.kind), node.kind === 'label'),
      description: text(node.description ?? '', 1200, 'node description'),
      entityType: text(node.entityType ?? '', 40, 'entity type'),
    };
    if (node.kind === 'label') {
      if (node.width !== undefined) result.width = number(node.width, 48, 40000);
      if (node.height !== undefined) result.height = number(node.height, 24, 40000);
      if (node.textStyle !== undefined) result.textStyle = normalizeTextStyle(node.textStyle);
      if (node.textRanges !== undefined) {
        try { result.textRanges = normalizeTextRanges(node.textRanges, result.label); }
        catch (error) { throw new InputError(error.message); }
      }
      if (node.locked !== undefined) {
        if (typeof node.locked !== 'boolean') throw new InputError('Invalid text lock.');
        result.locked = node.locked;
      }
      if (node.url) result.url = boardUrl(node.url);
    }
    if (containerKinds.has(node.kind)) {
      result.width = number(node.width, 100, 40000);
      result.height = number(node.height, 70, 40000);
    }
    if (mediaKinds.has(node.kind)) {
      result.width = number(node.width, 120, 40000);
      result.height = number(node.height, node.kind === 'image' ? 76 : 74, 40000);
      if (node.kind === 'link') result.url = boardUrl(node.url);
      else result.assetId = graphId(node.assetId);
    }
    if (boardKinds.has(node.kind)) {
      const ink = node.kind === 'ink';
      result.width = number(node.width, ink ? 1 : 48, 40000);
      result.height = number(node.height, ink ? 1 : 42, 40000);
      if (!tones.has(node.tone)) throw new InputError('Choose a valid board color.');
      result.tone = node.tone;
      if (node.kind === 'shape') {
        if (!shapes.has(node.shape)) throw new InputError('Choose a valid board shape.');
        result.shape = node.shape;
      }
      if (ink) {
        if (!Array.isArray(node.points) || node.points.length < 2 || node.points.length > 1600) {
          throw new InputError('A pen stroke must contain between 2 and 1,600 points.');
        }
        result.points = node.points.map((value) => ({ x: number(value?.x, 0, result.width), y: number(value?.y, 0, result.height) }));
      }
    }
    if (node.parentId != null) result.parentId = graphId(node.parentId);
    if (node.entityId != null) result.entityId = graphId(node.entityId);
    if (node.sourceIds != null) {
      if (!Array.isArray(node.sourceIds) || node.sourceIds.length > 40) throw new InputError('A node can link up to 40 sources.');
      result.sourceIds = [...new Set(node.sourceIds.map(graphId))];
    }
    byId.set(id, result);
    return result;
  });

  for (const node of safeNodes) {
    if (node.parentId && (containerKinds.has(node.kind) || !containerKinds.has(byId.get(node.parentId)?.kind))) {
      throw new InputError('A grouped node must refer to a frame or group in this graph.');
    }
  }
  const edgeIds = new Set();
  const safeEdges = edges.map((edge) => {
    const id = graphId(edge?.id);
    const { source, target, style, direction, dashed } = edge;
    if (edgeIds.has(id) || source === target || !byId.has(source) || !byId.has(target)
      || [byId.get(source).kind, byId.get(target).kind].some((kind) => containerKinds.has(kind) || kind === 'ink')
      || !styles.has(style) || !directions.has(direction) || typeof dashed !== 'boolean') {
      throw new InputError('Invalid graph connection.');
    }
    edgeIds.add(id);
    const result = { id, source, target, style, direction, dashed, label: text(edge.label, 80, 'connection label') };
    if (edge.strokeWidth !== undefined) result.strokeWidth = number(edge.strokeWidth, .5, 12);
    for (const key of ['sourceSide', 'targetSide']) {
      if (edge[key] === undefined) continue;
      if (!['left', 'right', 'top', 'bottom'].includes(edge[key])) throw new InputError('Choose a valid connection side.');
      result[key] = edge[key];
    }
    return result;
  });
  if (snapshot.grid !== undefined && !['dots', 'lines', 'none'].includes(snapshot.grid)) throw new InputError('Choose a valid grid pattern.');
  return {
    nodes: safeNodes, edges: safeEdges,
    ...(snapshot.grid !== undefined ? { grid: snapshot.grid } : {}),
    viewport: { ...point(viewport), zoom: number(viewport?.zoom, 0.1, 4) }, snap: snapshot.snap === true,
  };
}

export class Graphs {
  constructor(cases) {
    this.cases = cases;
    this.db = cases.db;
    this.assets = new BoardAssets(cases, (id) => this.ensureCase(id));
    this.records = new WorkspaceRecords(cases, this);
  }

  ensureCase(caseId) {
    const item = this.cases.requireAvailable(graphId(caseId));
    return item.id;
  }

  list(caseId) {
    return this.db.prepare('SELECT id, summary FROM graphs WHERE case_id = ?').all(this.ensureCase(caseId))
      .map((row) => this.cases.decode(`graph-summary:${row.id}`, row.summary))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.title.localeCompare(b.title));
  }

  get(caseId, id) {
    const row = this.db.prepare('SELECT * FROM graphs WHERE case_id = ? AND id = ?').get(this.ensureCase(caseId), graphId(id));
    if (!row) throw new InputError('Graph not found in this investigation.');
    return this.unpack(row);
  }

  unpack(row) {
    return { ...this.cases.decode(`graph-summary:${row.id}`, row.summary), revision: row.revision,
      snapshot: this.cases.decode(`graph-snapshot:${row.id}`, row.snapshot) };
  }

  rawList(caseId) {
    return this.db.prepare('SELECT * FROM graphs WHERE case_id = ?').all(caseId).map((row) => this.unpack(row));
  }

  organize(caseId, id, input) {
    const { revision: _revision, snapshot: _snapshot, ...summary } = this.get(caseId, id);
    return this.organizeSummary(caseId, summary, input);
  }

  organizeSummary(caseId, summary, input) {
    const next = { ...summary, ...organization(input, summary) };
    this.db.prepare('UPDATE graphs SET summary = ? WHERE case_id = ? AND id = ?')
      .run(this.cases.encode(`graph-summary:${summary.id}`, next), caseId, summary.id);
    return next;
  }

  renameFolder(caseId, from, to) {
    const name = organization({ folder: to }).folder;
    if (!name || typeof from !== 'string' || !from.trim()) throw new InputError('Enter a folder name.');
    return transaction(this.db, () => this.list(caseId).filter((graph) => graph.folder === from)
      .map((graph) => this.organizeSummary(caseId, graph, { folder: name })));
  }

  create(caseId, title) {
    const id = randomUUID();
    const summary = {
      id, title: text(title, 100, 'graph name', true),
      updatedAt: new Date().toISOString(), nodeCount: 0, connectionCount: 0,
    };
    const snapshot = { nodes: [], edges: [], viewport: { x: 0, y: 0, zoom: 1 } };
    return transaction(this.db, () => {
      const owner = this.ensureCase(caseId);
      this.insert(owner, summary, snapshot);
      this.cases.recordActivity(owner, 'graphCreated');
      return { ...summary, revision: 0, snapshot };
    });
  }

  insert(caseId, summary, snapshot) {
    const { id } = summary;
    this.db.prepare('INSERT INTO graphs VALUES (?, ?, ?, ?, ?)').run(id, caseId, 0,
      this.cases.encode(`graph-summary:${id}`, summary), this.cases.encode(`graph-snapshot:${id}`, snapshot));
  }

  copyCase(sourceId, targetId) {
    for (const summary of this.list(sourceId)) {
      const { snapshot } = this.get(sourceId, summary.id);
      for (const assetId of new Set(snapshot.nodes.flatMap((node) => node.assetId ? [node.assetId] : []))) {
        this.assets.copy(sourceId, targetId, assetId);
      }
      this.insert(targetId, { ...summary, id: randomUUID(), updatedAt: new Date().toISOString() }, snapshot);
    }
  }

  validateResources(caseId, snapshot) {
    const assetTypes = new Map();
    const records = new Map();
    const kindOf = (id) => {
      if (!records.has(id)) records.set(id, this.records.get(caseId, id).kind);
      return records.get(id);
    };
    for (const node of snapshot.nodes) {
      if (node.assetId) {
        if (!assetTypes.has(node.assetId)) assetTypes.set(node.assetId, this.assets.metadata(caseId, node.assetId).mime.startsWith('image/'));
        if ((node.kind === 'image') !== assetTypes.get(node.assetId)) throw new InputError('The attachment type does not match this board object.');
      }
      if (node.entityId && kindOf(node.entityId) !== 'entity') throw new InputError('Choose an entity from this investigation.');
      if (node.sourceIds?.some((id) => kindOf(id) !== 'source')) throw new InputError('Choose sources from this investigation.');
    }
  }

  save(caseId, id, input) {
    const { revision, title, snapshot } = input ?? {};
    const body = normalizeGraphSnapshot(snapshot);
    const name = text(title, 100, 'graph name', true);
    return transaction(this.db, () => {
      const old = this.get(caseId, id);
      if (old.revision !== revision) throw new InputError('This graph changed. Reload it before saving another version.');
      this.validateResources(caseId, body);
      const summary = {
        id, title: name, updatedAt: new Date().toISOString(),
        nodeCount: body.nodes.filter((node) => !containerKinds.has(node.kind)).length,
        connectionCount: body.edges.length, ...organization(old),
      };
      this.db.prepare('UPDATE graphs SET revision = ?, summary = ?, snapshot = ? WHERE id = ? AND case_id = ?').run(revision + 1,
        this.cases.encode(`graph-summary:${id}`, summary), this.cases.encode(`graph-snapshot:${id}`, body), id, caseId);
      if (name !== old.title) this.cases.recordActivity(caseId, 'graphRenamed');
      return { ...summary, revision: revision + 1 };
    });
  }
}
