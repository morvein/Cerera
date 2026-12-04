import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { InputError } from './investigations.mjs';

export async function createEditorLibrary(paths) {
  // The build copies the canonical editor store so packaged Cerera uses identical validation.
  const { Store } = await import('./report-editor-store.mjs');
  return new EditorLibrary(Store, paths);
}

export class EditorLibrary {
  constructor(Store, paths) { this.Store = Store; this.paths = paths; }
  libraries() { return Object.entries(this.paths).filter(([, path]) => existsSync(path)).map(([name]) => name); }
  execute(operation, p) {
    if (!Object.hasOwn(this.paths, p.library) || !existsSync(this.paths[p.library])) throw new InputError('The report editor library is unavailable.');
    const store = new this.Store(this.paths[p.library]);
    try {
      if (operation === 'list_editor_reports') return store.list(p.query ?? '');
      if (operation === 'list_editor_templates') return store.templates();
      if (operation === 'save_editor_template') {
        if (typeof p.name !== 'string' || !p.name.trim() || !['page', 'report'].includes(p.kind) || !p.payload || typeof p.payload !== 'object' || JSON.stringify(p.payload).length > 1_500_000) throw new InputError('Invalid Gemini tool arguments.');
        return { id: store.saveTemplate(p.name, p.kind, p.payload), title: p.name };
      }
      if (operation === 'read_editor_asset') {
        const asset = store.getAsset(p.id);
        if (!asset || !['image/png', 'image/jpeg', 'image/webp'].includes(asset.mime)) throw new InputError('This attachment is not a supported text, image or PDF file.');
        if (asset.data.length > 8_000_000) throw new InputError('This attachment is too large for Gemini. Choose a file up to 8 MB.');
        return { metadata: { id: p.id, mime: asset.mime }, inlineData: { mimeType: asset.mime, data: Buffer.from(asset.data).toString('base64') } };
      }
      const report = store.get(p.id);
      if (!report) throw new InputError('The editor report was not found.');
      if (operation === 'get_editor_report') return report;
      if (operation === 'update_editor_report') {
        if (report.updated !== p.updated) throw new InputError('The editor report changed. Read it again before editing.');
        if (!p.patch || typeof p.patch !== 'object' || Array.isArray(p.patch)) throw new InputError('Invalid Gemini tool arguments.');
        // The timestamp is checked again atomically by Store.save.
        const next = { ...report, ...p.patch, id: report.id, updated: report.updated };
        const updated = store.save(next);
        return { id: next.id, title: next.title, updated };
      }
      if (operation === 'copy_editor_report') {
        const next = { ...report, id: randomUUID(), title: p.title ?? `${report.title} (Gemini)` };
        const updated = store.save(next);
        return { id: next.id, title: next.title, updated };
      }
      throw new InputError('Unknown Gemini operation.');
    } catch (error) {
      if (error instanceof InputError) throw error;
      throw new InputError(error.message || 'The report editor library is unavailable.');
    } finally { store.db.close(); }
  }
}

export function editorLibraryPaths(appData, customPath, isolated = false) {
  if (customPath) return { Polya: join(customPath, 'reports.sqlite') };
  if (isolated) return {};
  return { Polya: join(appData, 'Polya', 'reports.sqlite'), 'Polya (development)': join(appData, 'polya-report-editor', 'reports.sqlite') };
}
