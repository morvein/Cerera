import { randomUUID } from 'node:crypto';
import { seal, unseal } from './crypto.mjs';
import { transaction } from './database.mjs';

const statuses = new Set(['active', 'completed', 'archived']);
const origins = [[29, 37], [69, 34], [49, 69], [19, 70], [79, 67], [51, 19], [22, 19], [78, 20], [51, 46]];

export class InputError extends Error {}

export function organization(input, existing) {
  const folder = input?.folder ?? existing?.folder ?? '';
  if (typeof folder !== 'string' || folder.length > 80) throw new InputError('Use a folder name of up to 80 characters.');
  return { folder: folder.trim(), favorite: (input?.favorite ?? existing?.favorite) === true };
}

export class Investigations {
  constructor(db, key, accountId) {
    this.db = db;
    this.key = key;
    this.accountId = accountId;
  }

  encode(scope, value) {
    return seal(this.key, `cerera:v1:${this.accountId}:${scope}`, Buffer.from(JSON.stringify(value)));
  }

  decode(scope, payload) {
    return JSON.parse(unseal(this.key, `cerera:v1:${this.accountId}:${scope}`, payload));
  }

  list() {
    return this.db.prepare('SELECT id, payload FROM investigations').all()
      .map(({ id, payload }) => this.decode(`case:${id}`, payload));
  }

  get(id) {
    const row = this.db.prepare('SELECT payload FROM investigations WHERE id = ?').get(String(id));
    if (!row) throw new InputError('Investigation not found in this workspace.');
    return this.decode(`case:${id}`, row.payload);
  }

  requireAvailable(id) {
    const item = this.get(id);
    const seen = new Set();
    for (let current = item; current; current = current.parentId ? this.get(current.parentId) : null) {
      if (seen.has(current.id)) throw new InputError('Invalid case hierarchy.');
      seen.add(current.id);
      if (current.deletedAt) throw new InputError('Restore this investigation and its parent case first.');
    }
    return item;
  }

  listAvailable() {
    const items = this.list();
    const byId = new Map(items.map(item => [item.id, item]));
    return items.filter(item => {
      const seen = new Set();
      for (let current = item; current; current = byId.get(current.parentId)) {
        if (current.deletedAt || seen.has(current.id)) return false;
        seen.add(current.id);
        if (current.parentId && !byId.has(current.parentId)) return false;
      }
      return true;
    });
  }

  descendants(id) {
    const children = new Map();
    for (const item of this.list()) {
      const siblings = children.get(item.parentId) ?? [];
      siblings.push(item); children.set(item.parentId, siblings);
    }
    const result = [], seen = new Set([id]), queue = [id];
    for (let index = 0; index < queue.length; index++) {
      for (const item of children.get(queue[index]) ?? []) {
        if (seen.has(item.id)) throw new InputError('Invalid case hierarchy.');
        seen.add(item.id); result.push(item); queue.push(item.id);
      }
    }
    return result;
  }

  dashboard(id) {
    const item = this.requireAvailable(id);
    const activity = this.db.prepare('SELECT payload FROM activity WHERE case_id = ? ORDER BY seq DESC LIMIT 12').all(id)
      .map(({ payload }) => this.decode(`activity:${id}`, payload));
    return { item, activity };
  }

  activityLog(id) {
    return this.db.prepare('SELECT payload FROM activity WHERE case_id = ? ORDER BY seq').all(id)
      .map(({ payload }) => this.decode(`activity:${id}`, payload));
  }

  save(item, action, addRelated) {
    transaction(this.db, () => {
      this.insert(item);
      if (action) this.recordActivity(item.id, action);
      addRelated?.(item.id);
    });
    return item;
  }

  insert(item) {
    this.db.prepare(`INSERT INTO investigations (id, payload) VALUES (?, ?)
      ON CONFLICT(id) DO UPDATE SET payload = excluded.payload`).run(item.id, this.encode(`case:${item.id}`, item));
  }

  recordActivity(id, action, title) {
    this.insertActivity(id, { action, timestamp: new Date().toISOString(), ...(title ? { title } : {}) });
  }

  insertActivity(id, activity) {
    this.db.prepare('INSERT INTO activity (case_id, payload) VALUES (?, ?)')
      .run(id, this.encode(`activity:${id}`, activity));
  }

  newItem(input) {
    const title = typeof input?.title === 'string' ? input.title.trim() : '';
    const description = typeof input?.description === 'string' ? input.description.trim() : '';
    if (!title || title.length > 100) throw new InputError('Enter a title between 1 and 100 characters.');
    if (description.length > 4000) throw new InputError('Use up to 4,000 characters for the description.');
    const parentId = input?.parentId ?? null;
    if (parentId !== null) {
      if (typeof parentId !== 'string') throw new InputError('Invalid parent case.');
      this.requireAvailable(parentId);
    }
    const items = this.list().filter((item) => !item.deletedAt && (item.parentId ?? null) === parentId);
    const position = origins.find(([x, y]) => !items.some((item) => Math.hypot(item.x - x, item.y - y) < 12));
    const [x, y] = position ?? [19 + (items.length * 17) % 65, 20 + (items.length * 13) % 57];
    const now = new Date().toISOString();
    return {
      id: randomUUID(), title, description, status: 'active', createdAt: now, updatedAt: now,
      lastOpenedAt: null, deletedAt: null, parentId, x, y, ...organization(input),
    };
  }

  create(input, action = 'created', addRelated) {
    return this.save(this.newItem(input), action, addRelated);
  }

  renameFolder(from, to) {
    const name = organization({ folder: to }).folder;
    if (!name || typeof from !== 'string' || !from.trim()) throw new InputError('Enter a folder name.');
    return transaction(this.db, () => {
      const items = this.list().filter((item) => item.folder === from);
      return items.map((item) => {
        const updated = { ...item, folder: name };
        this.insert(updated);
        return updated;
      });
    });
  }

  moveMany(positions) {
    if (!Array.isArray(positions) || positions.length > 10000) throw new InputError('Invalid map positions.');
    const ids = new Set();
    const moved = positions.map((point) => {
      if (typeof point?.id !== 'string' || ids.has(point.id) || !Number.isFinite(point.x) || !Number.isFinite(point.y)) throw new InputError('Invalid map position.');
      ids.add(point.id);
      const item = this.get(point.id);
      if (item.deletedAt) throw new InputError('Restore this investigation first.');
      return { ...item, x: Math.min(94, Math.max(6, point.x)), y: Math.min(91, Math.max(9, point.y)) };
    });
    return transaction(this.db, () => { moved.forEach((item) => this.insert(item)); return moved; });
  }

  change(id, operation, input, copyGraphs) {
    const item = this.get(id);
    if (item.deletedAt && operation !== 'restore') throw new InputError('Restore this investigation first.');
    const now = new Date().toISOString();
    switch (operation) {
      case 'edit': {
        const title = typeof input?.title === 'string' ? input.title.trim() : '';
        const description = typeof input?.description === 'string' ? input.description.trim() : '';
        if (!title || title.length > 100) throw new InputError('Enter a title between 1 and 100 characters.');
        if (description.length > 4000) throw new InputError('Use up to 4,000 characters for the description.');
        if (!statuses.has(input.status)) throw new InputError('Choose a valid status.');
        const details = organization(input, item);
        if (item.title === title && item.description === description && item.status === input.status
          && (item.folder ?? '') === details.folder && Boolean(item.favorite) === details.favorite) return item;
        return this.save({ ...item, ...details, title, description, status: input.status, updatedAt: now }, 'updated');
      }
      case 'open':
        this.requireAvailable(id);
        return this.save({ ...item, lastOpenedAt: now });
      case 'move': {
        if (!Number.isFinite(input?.x) || !Number.isFinite(input?.y)) throw new InputError('Invalid map position.');
        const x = Math.min(94, Math.max(6, input.x));
        const y = Math.min(91, Math.max(9, input.y));
        return this.save({ ...item, x, y });
      }
      case 'duplicate': {
        this.requireAvailable(id);
        const descendants = this.descendants(id);
        return transaction(this.db, () => {
          const ids = new Map();
          let root;
          for (const source of [item, ...descendants]) {
            const copy = this.newItem({ ...source, parentId: source.id === id ? item.parentId : ids.get(source.parentId),
              title: source.id === id ? `${item.title.slice(0, 93)} (copy)` : source.title });
            ids.set(source.id, copy.id);
            copy.status = source.status;
            if (source.id !== id) { copy.x = source.x; copy.y = source.y; }
            this.insert(copy);
            this.recordActivity(copy.id, 'duplicated');
            copyGraphs?.(source.id, copy.id);
            if (source.id === id) root = copy;
          }
          // Preserve individually trashed children after the whole tree is created.
          for (const source of descendants.filter(child => child.deletedAt)) {
            this.insert({ ...this.get(ids.get(source.id)), deletedAt: now });
          }
          return root;
        });
      }
      case 'delete':
        return this.save({ ...item, deletedAt: now, updatedAt: now }, 'deleted');
      case 'restore':
        if (item.parentId) this.requireAvailable(item.parentId);
        return item.deletedAt ? this.save({ ...item, deletedAt: null, updatedAt: now }, 'restored') : item;
      default:
        throw new InputError('Unknown investigation action.');
    }
  }
}
