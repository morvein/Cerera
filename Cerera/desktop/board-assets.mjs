import { createHash, randomUUID } from 'node:crypto';
import { basename } from 'node:path';
import { seal, unseal } from './crypto.mjs';
import { transaction } from './database.mjs';
import { InputError, organization } from './investigations.mjs';

export const maxBoardFileSize = 25 * 1024 * 1024;
export const maxBoardBatchSize = 60 * 1024 * 1024;
export const maxBoardFiles = 8;

export function boardUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) throw new InputError('Enter a valid HTTP or HTTPS link.');
  const trimmed = value.trim();
  let url;
  try { url = new URL(/^www\./i.test(trimmed) ? `https://${trimmed}` : trimmed); }
  catch { throw new InputError('Enter a valid HTTP or HTTPS link.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.href.length > 2048) {
    throw new InputError('Use an HTTP or HTTPS link without embedded credentials.');
  }
  return url.href;
}

function mediaType(bytes) {
  if (bytes.length >= 24 && bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png';
  if (bytes.length >= 12 && bytes.subarray(0, 3).toString('hex') === 'ffd8ff') return 'image/jpeg';
  const signature = bytes.subarray(0, 12).toString('ascii');
  if (signature.startsWith('GIF87a') || signature.startsWith('GIF89a')) return 'image/gif';
  if (signature.startsWith('RIFF') && signature.endsWith('WEBP')) return 'image/webp';
  if (signature.startsWith('%PDF-')) return 'application/pdf';
  return 'application/octet-stream';
}

export function validateBoardFiles(files) {
  if (!Array.isArray(files) || !files.length || files.length > maxBoardFiles) throw new InputError('Choose up to 8 files at a time.');
  let size = 0;
  for (const file of files) {
    if (!Number.isSafeInteger(file?.size) || file.size <= 0 || file.size > maxBoardFileSize) throw new InputError('Choose non-empty files of 25 MB or less.');
    size += file.size;
    if (size > maxBoardBatchSize) throw new InputError('Choose a batch of files totaling 60 MB or less.');
  }
}

export class BoardAssets {
  constructor(cases, ensureCase) {
    this.cases = cases;
    this.db = cases.db;
    this.ensureCase = ensureCase;
  }

  dataScope(id) { return `cerera:v1:${this.cases.accountId}:board-asset:${id}`; }

  add(caseId, files, imagesOnly = false) {
    const owner = this.ensureCase(caseId);
    validateBoardFiles(Array.isArray(files) ? files.map((file) => ({ size: file?.data instanceof Uint8Array ? file.data.byteLength : 0 })) : files);
    return transaction(this.db, () => files.map((file) => {
      const item = this.insert(owner, file);
      if (imagesOnly && !item.mime.startsWith('image/')) throw new InputError('Choose PNG, JPEG, GIF or WebP images.');
      return item;
    }));
  }

  insert(owner, file, id = randomUUID()) {
    if (typeof file.name !== 'string' || !file.name.trim()) throw new InputError('The attached file has no name.');
    if (!(file.data instanceof Uint8Array) || !file.data.byteLength || file.data.byteLength > maxBoardFileSize) throw new InputError('Choose non-empty files of 25 MB or less.');
    const name = basename(file.name).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '').slice(0, 230) || 'Attachment';
    const data = Buffer.from(file.data.buffer, file.data.byteOffset, file.data.byteLength);
    const sha256 = createHash('sha256').update(data).digest('hex');
    if (file.sha256 && file.sha256 !== sha256) throw new InputError('An attachment did not match its recorded SHA-256.');
    const metadata = { id, name, size: data.length, mime: mediaType(data), sha256, ...organization(file) };
    this.db.prepare('INSERT INTO board_assets VALUES (?, ?, ?, ?)').run(owner, id,
      this.cases.encode(`board-asset-meta:${id}`, metadata), seal(this.cases.key, this.dataScope(id), data));
    return metadata;
  }

  metadata(caseId, id) {
    const row = this.db.prepare('SELECT metadata FROM board_assets WHERE case_id = ? AND id = ?').get(caseId, id);
    if (!row) throw new InputError('Attachment not found in this investigation.');
    return this.cases.decode(`board-asset-meta:${id}`, row.metadata);
  }

  list(caseId) {
    return this.rawList(this.ensureCase(caseId));
  }

  rawList(caseId) {
    return this.db.prepare('SELECT id, metadata FROM board_assets WHERE case_id = ?').all(caseId)
      .map((row) => this.cases.decode(`board-asset-meta:${row.id}`, row.metadata));
  }

  organize(caseId, id, input) {
    const metadata = this.metadata(this.ensureCase(caseId), id);
    return this.organizeMetadata(caseId, metadata, input);
  }

  organizeMetadata(caseId, metadata, input) {
    const next = { ...metadata, ...organization(input, metadata) };
    this.db.prepare('UPDATE board_assets SET metadata = ? WHERE case_id = ? AND id = ?')
      .run(this.cases.encode(`board-asset-meta:${metadata.id}`, next), caseId, metadata.id);
    return next;
  }

  renameFolder(caseId, from, to) {
    const name = organization({ folder: to }).folder;
    if (!name || typeof from !== 'string' || !from.trim()) throw new InputError('Enter a folder name.');
    return transaction(this.db, () => this.list(caseId).filter((file) => file.folder === from)
      .map((file) => this.organizeMetadata(caseId, file, { folder: name })));
  }

  verify(caseId, id) {
    const { data, ...metadata } = this.get(caseId, id);
    const sha256 = createHash('sha256').update(data).digest('hex');
    if (!metadata.sha256) {
      this.db.prepare('UPDATE board_assets SET metadata = ? WHERE case_id = ? AND id = ?')
        .run(this.cases.encode(`board-asset-meta:${id}`, { ...metadata, sha256 }), caseId, id);
    }
    return { sha256, verified: !metadata.sha256 || metadata.sha256 === sha256 };
  }

  get(caseId, id) {
    return this.rawGet(this.ensureCase(caseId), id);
  }

  rawGet(owner, id) {
    if (typeof id !== 'string') throw new InputError('Invalid attachment identifier.');
    const row = this.db.prepare('SELECT metadata, data FROM board_assets WHERE case_id = ? AND id = ?').get(owner, id);
    if (!row) throw new InputError('Attachment not found in this investigation.');
    return { ...this.cases.decode(`board-asset-meta:${id}`, row.metadata), data: unseal(this.cases.key, this.dataScope(id), row.data) };
  }

  copy(source, target, id) {
    this.db.prepare(`INSERT OR IGNORE INTO board_assets (case_id, id, metadata, data)
      SELECT ?, id, metadata, data FROM board_assets WHERE case_id = ? AND id = ?`).run(target, source, id);
  }
}
