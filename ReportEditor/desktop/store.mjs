import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { open, rename, rm, writeFile } from 'node:fs/promises';

export const schemaVersion = 1;
export const assetLimit = 32 * 1024 * 1024;
export const projectLimit = 512 * 1024 * 1024;
const hashPattern = /^[a-f0-9]{64}$/;
const assetKeys = new Set(['asset', 'asset2', 'headerLogo', 'watermarkAsset']);

// Bound untrusted models before recursive rendering, searching or serialization.
function validateTree(value) {
  const stack = [[value, 0]];
  const seen = new Set();
  let count = 0;
  while (stack.length) {
    const [item, depth, leaving] = stack.pop();
    if (leaving) { seen.delete(item); continue; }
    if (++count > 200_000 || depth > 64) throw new Error('Модель отчёта слишком сложная.');
    if (!item || typeof item !== 'object') continue;
    if (seen.has(item)) throw new Error('Модель отчёта содержит повторяющиеся объекты.');
    seen.add(item);
    stack.push([item, depth, true]);
    for (const child of Object.values(item)) {
      if (count + stack.length > 200_000) throw new Error('Модель отчёта слишком сложная.');
      stack.push([child, depth + 1]);
    }
  }
}

function documentText(node) {
  if (!node || typeof node !== 'object') return '';
  if (node.type === 'text') return typeof node.text === 'string' ? node.text : '';
  if (node.type === 'hardBreak') return '\n';
  const separator = ['paragraph', 'heading', 'codeBlock'].includes(node.type) ? '' : '\n';
  return Array.isArray(node.content) ? node.content.map(documentText).join(separator) : '';
}

function stringValues(value) {
  if (typeof value === 'string') return [value];
  if (!value || typeof value !== 'object') return [];
  return Object.values(value).flatMap(stringValues);
}

function searchText(payload) {
  const report = JSON.parse(payload);
  return [documentText(report.doc), ...stringValues(report)].join('\n').toLocaleLowerCase();
}

export function reportAssets(report) {
  const hashes = new Set();
  function visit(value) {
    if (!value || typeof value !== 'object') return;
    for (const [key, item] of Object.entries(value)) {
      if (assetKeys.has(key) && typeof item === 'string' && hashPattern.test(item)) hashes.add(item);
      else if (typeof item === 'object') visit(item);
    }
  }
  visit(report);
  return [...hashes];
}

export function assetInfo(input) {
  const bytes = Buffer.from(input);
  if (!bytes.length || bytes.length > assetLimit) throw new Error('Размер вложения должен быть от 1 байта до 32 МБ.');
  const prefix = bytes.subarray(0, 12);
  const text = prefix.toString('ascii');
  if (prefix.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return { mime: 'image/png' };
  if (prefix[0] === 255 && prefix[1] === 216 && prefix[2] === 255) return { mime: 'image/jpeg' };
  if (text.startsWith('RIFF') && text.slice(8) === 'WEBP') return { mime: 'image/webp' };
  if (text.startsWith('GIF87a') || text.startsWith('GIF89a')) return { mime: 'image/gif' };
  if (bytes.length >= 12 && (bytes.readUInt32BE(0) === 0x00010000 || text.startsWith('OTTO'))) {
    const count = bytes.readUInt16BE(4);
    if (count < 1 || 12 + count * 16 > bytes.length) throw new Error('Не удалось прочитать таблицы шрифта.');
    for (let idx = 0; idx < count; idx++) {
      const entry = 12 + idx * 16;
      if (bytes.toString('ascii', entry, entry + 4) !== 'OS/2') continue;
      const offset = bytes.readUInt32BE(entry + 8), size = bytes.readUInt32BE(entry + 12);
      if (size < 10 || offset + size > bytes.length) break;
      const flags = bytes.readUInt16BE(offset + 8);
      return { mime: text.startsWith('OTTO') ? 'font/otf' : 'font/ttf', embed: (flags & 0x0302) === 0 };
    }
    return { mime: text.startsWith('OTTO') ? 'font/otf' : 'font/ttf', embed: false };
  }
  const xml = bytes.toString('utf8');
  if (/^\s*(?:<\?xml[^>]*\?>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg(?:\s|>)/i.test(xml)) {
    // Images are served only through <img> or CSS, and SVG documents receive a sandboxed CSP.
    return { mime: 'image/svg+xml' };
  }
  throw new Error('Поддерживаются файлы PNG, JPEG, WebP, GIF, SVG, TTF и OTF.');
}

export function validateReport(value) {
  validateTree(value);
  if (!value || typeof value !== 'object' || !/^[\da-f-]{36}$/i.test(value.id ?? '') ||
    typeof value.title !== 'string' || !value.title.trim() || value.title.length > 250 ||
    typeof value.folder !== 'string' || value.folder.length > 250 ||
    value.doc?.type !== 'doc' || !Array.isArray(value.doc.content) || !value.doc.content.length ||
    !value.doc.content.every(section => section?.type === 'sheetSection' && Array.isArray(section.content) && section.content.length) ||
    !value.page || typeof value.page !== 'object') throw new Error('Файл не содержит поддерживаемый отчёт.');
  const payload = JSON.stringify(value);
  if (Buffer.byteLength(payload) > 32 * 1024 * 1024) throw new Error('Текстовая модель отчёта превышает 32 МБ.');
  return payload;
}

export async function atomicWrite(path, content) {
  const temp = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, content, { flag: 'wx', flush: true });
    await rename(temp, path);
  } finally { await rm(temp, { force: true }).catch(() => {}); }
}

export class Store {
  constructor(path) {
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS reports(id TEXT PRIMARY KEY, title TEXT NOT NULL, folder TEXT NOT NULL, updated INTEGER NOT NULL, payload TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS assets(hash TEXT PRIMARY KEY, mime TEXT NOT NULL, data BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS templates(id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, payload TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS preferences(key TEXT PRIMARY KEY, payload TEXT NOT NULL);`);
  }

  list(query = '') {
    const search = String(query).trim();
    if (!search) return this.db.prepare('SELECT id,title,folder,updated FROM reports ORDER BY updated DESC').all();
    const needle = search.toLocaleLowerCase();
    return this.db.prepare('SELECT id,title,folder,updated,payload FROM reports ORDER BY updated DESC').all()
      .filter(row => `${row.title} ${row.folder}`.toLocaleLowerCase().includes(needle) || searchText(row.payload).includes(needle))
      .map(({ payload, ...row }) => row);
  }

  get(id) {
    const row = this.db.prepare('SELECT payload FROM reports WHERE id=?').get(String(id));
    return row ? JSON.parse(row.payload) : null;
  }

  save(report) {
    const current = this.db.prepare('SELECT updated FROM reports WHERE id=?').get(report.id);
    if (current && current.updated !== report.updated) throw new Error('Отчёт изменён в другом окне или Gemini. Откройте его заново перед сохранением.');
    const updated = Math.max(Date.now(), (current?.updated ?? 0) + 1);
    const payload = validateReport({ ...report, updated });
    const result = this.db.prepare(`INSERT INTO reports VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
      title=excluded.title,folder=excluded.folder,updated=excluded.updated,payload=excluded.payload WHERE reports.updated=?`)
      .run(report.id, report.title, report.folder, updated, payload, report.updated ?? 0);
    if (!result.changes) throw new Error('Отчёт изменён в другом окне или Gemini. Откройте его заново перед сохранением.');
    return updated;
  }

  remove(id) { this.db.prepare('DELETE FROM reports WHERE id=?').run(String(id)); }

  addAsset(input) {
    const bytes = Buffer.from(input);
    const { mime, embed } = assetInfo(bytes);
    const hash = createHash('sha256').update(bytes).digest('hex');
    this.db.prepare('INSERT OR IGNORE INTO assets VALUES(?,?,?)').run(hash, mime, bytes);
    return { hash, mime, embed, bytes: bytes.length };
  }

  getAsset(hash) {
    return hashPattern.test(hash) ? this.db.prepare('SELECT mime,data FROM assets WHERE hash=?').get(hash) : undefined;
  }

  hasAsset(hash) {
    return hashPattern.test(hash) && Boolean(this.db.prepare('SELECT 1 FROM assets WHERE hash=?').get(hash));
  }

  preference(key, value) {
    if (value !== undefined) {
      this.db.prepare('INSERT INTO preferences VALUES(?,?) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload').run(key, JSON.stringify(value));
      return value;
    }
    const row = this.db.prepare('SELECT payload FROM preferences WHERE key=?').get(key);
    return row ? JSON.parse(row.payload) : null;
  }

  templates() {
    return this.db.prepare('SELECT id,name,kind,payload FROM templates ORDER BY name').all().map(row => ({ ...row, payload: JSON.parse(row.payload) }));
  }

  saveTemplate(name, kind, payload) {
    const id = randomUUID();
    this.db.prepare('INSERT INTO templates VALUES(?,?,?,?)').run(id, String(name).slice(0, 100), kind === 'page' ? 'page' : 'report', JSON.stringify(payload));
    return id;
  }

  deleteTemplate(id) { this.db.prepare('DELETE FROM templates WHERE id=?').run(String(id)); }

  async exportReport(path, report) {
    let size = Buffer.byteLength(validateReport(report)) + 1024;
    const assets = reportAssets(report).map(hash => {
      const row = this.getAsset(hash);
      if (!row) throw new Error(`Вложение ${hash.slice(0, 12)} отсутствует.`);
      size += Math.ceil(row.data.length / 3) * 4 + 128;
      if (size > projectLimit) throw new Error('Размер файла отчёта превышает 512 МБ.');
      return { hash, data: Buffer.from(row.data).toString('base64') };
    });
    const content = JSON.stringify({ format: 'polya-osr', version: schemaVersion, report, assets });
    if (Buffer.byteLength(content) > projectLimit) throw new Error('Размер файла отчёта превышает 512 МБ.');
    await atomicWrite(path, content);
  }

  async importReport(path) {
    const file = await open(path, 'r');
    let bytes;
    try {
      const info = await file.stat();
      if (!info.isFile() || info.size > projectLimit) throw new Error('Размер файла отчёта превышает 512 МБ.');
      // Read no more than the validated size even if another process grows the file.
      bytes = Buffer.alloc(info.size);
      let offset = 0;
      while (offset < bytes.length) {
        const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, null);
        if (!bytesRead) break;
        offset += bytesRead;
      }
      bytes = bytes.subarray(0, offset);
    } finally { await file.close(); }
    const pack = JSON.parse(bytes.toString('utf8'));
    if (pack?.format !== 'polya-osr' || pack.version !== schemaVersion || !Array.isArray(pack.assets)) throw new Error('Неподдерживаемая версия файла OSR.');
    const report = { ...pack.report, id: randomUUID() };
    validateReport(report);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const included = new Set();
      for (const asset of pack.assets) {
        if (!asset || typeof asset.data !== 'string' || asset.data.length > Math.ceil(assetLimit / 3) * 4 || !hashPattern.test(asset.hash)
          || included.has(asset.hash) || asset.data.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(asset.data)) throw new Error('Файл содержит повреждённое вложение.');
        if (this.addAsset(Buffer.from(asset.data, 'base64')).hash !== asset.hash) throw new Error('Контрольная сумма вложения не совпадает.');
        included.add(asset.hash);
      }
      for (const hash of reportAssets(report)) if (!included.has(hash)) throw new Error(`В файле отсутствует вложение ${hash.slice(0, 12)}.`);
      if (Array.isArray(report.fonts)) report.fonts = report.fonts.map(font => {
        const asset = this.getAsset(font.asset);
        if (!asset?.mime.startsWith('font/')) throw new Error('В файле отчёта отсутствует корректное вложение шрифта.');
        return { ...font, embed: Boolean(assetInfo(asset.data).embed) };
      });
      report.updated = this.save(report);
      this.db.exec('COMMIT');
      return report;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
}
