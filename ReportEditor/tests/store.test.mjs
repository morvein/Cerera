import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import test from 'node:test';
import { assetInfo, projectLimit, reportAssets, Store, validateReport } from '../desktop/store.mjs';
import { newReport, parsePageRange, pageGeometry, defaultPage, safeUrl } from '../src/model.ts';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+c5KsAAAAASUVORK5CYII=', 'base64');

test('library search finds visible text across formatting and JSON escapes', () => {
  const store = new Store(':memory:');
  try {
    const report = newReport('Search fixture');
    report.doc.content[0].content = [{ type: 'paragraph', content: [
      { type: 'text', text: 'Опера', marks: [{ type: 'bold' }] },
      { type: 'text', text: 'ция «Север» "архив"' },
    ] }, { type: 'paragraph', content: [{ type: 'text', text: 'Другой абзац' }] }];
    store.save(report);
    for (const query of ['ОПЕРАЦИЯ «СЕВЕР»', '"архив"']) assert.deepEqual(store.list(query).map(item => item.id), [report.id]);
    assert.deepEqual(store.list('архивДругой'), []);
  } finally { store.db.close(); }
});

test('page ranges are one-based, sorted and deduplicated', () => {
  assert.deepEqual(parsePageRange('12-15, 2–5, 8, 2', 20), [1, 2, 3, 4, 7, 11, 12, 13, 14]);
  for (const wrong of ['0', '5-2', '1,', '21', 'x', '1-99999999999']) assert.throws(() => parsePageRange(wrong, 20));
});

test('paper orientation and constrained margins keep a printable area', () => {
  const base = pageGeometry(defaultPage);
  assert.equal(base.widthMm, 210);
  assert.equal(base.heightMm, 297);
  const custom = pageGeometry({ ...defaultPage, format:'Custom', width: 105, height: 150, landscape: true, top:400, bottom:400, left:400, right:400 });
  assert.equal(custom.widthMm, 150);
  assert.equal(custom.heightMm, 105);
  assert.ok(custom.width - custom.left - custom.right > 110);
  assert.ok(custom.height - custom.top - custom.bottom > 140);
});

test('only explicit public link schemes and supported local assets are accepted', () => {
  for (const url of ['javascript:alert(1)', 'file:///C:/test', 'data:text/html,x', 'chrome://settings', 'example.org']) assert.equal(safeUrl(url), '');
  assert.equal(safeUrl(' HTTPS://example.org/report '), 'https://example.org/report');
  assert.equal(assetInfo(png).mime, 'image/png');
  assert.throws(() => assetInfo(Buffer.from('hi')), /Поддерживаются/);
  assert.throws(() => assetInfo(Buffer.from('<html><svg></svg></html>')), /Поддерживаются/);
});

test('SQLite reopen and versioned OSR preserve source bytes and reject tampered attachments', async () => {
  const root = resolve('.verify');
  await mkdir(root, { recursive: true });
  const directory = await mkdtemp(join(root, 'store-'));
  const first = new Store(join(directory, 'library.sqlite'));
  const second = new Store(join(directory, 'restored.sqlite'));
  try {
    const report = newReport('Сохранённый отчёт', 'Проект');
    const asset = first.addAsset(png);
    assert.equal(first.addAsset(png).hash, asset.hash);
    report.page.background.asset = asset.hash;
    report.cursor = 7;
    report.export = { range: '1–3', mode: 'range' };
    first.save(report);
    assert.deepEqual(reportAssets(report), [asset.hash]);
    assert.equal(first.list('СОХРАНЁННЫЙ')[0].id, report.id);
    const reopened = new Store(join(directory, 'library.sqlite'));
    try { assert.equal(reopened.get(report.id).cursor, 7); } finally { reopened.db.close(); }
    const path = join(directory, 'report.osr');
    await first.exportReport(path, report);
    const copy = await second.importReport(path);
    assert.notEqual(copy.id, report.id);
    assert.deepEqual(copy.doc, report.doc);
    assert.deepEqual(copy.page, report.page);
    assert.deepEqual(copy.export, report.export);
    assert.deepEqual(Buffer.from(second.getAsset(asset.hash).data), png);
    const altered = JSON.parse(await readFile(path, 'utf8'));
    altered.assets[0].hash = 'a'.repeat(64);
    await writeFile(path, JSON.stringify(altered));
    await assert.rejects(second.importReport(path), /Контрольная сумма/);
    assert.equal(second.list().length, 1);
  } finally { first.db.close(); second.db.close(); await rm(directory, { recursive: true, force: true }); }
});

test('untrusted reports reject excessive nesting, cycles and empty sections before storage', () => {
  const store = new Store(':memory:');
  try {
    const report = newReport('Untrusted model');
    let node = report.doc.content[0];
    for (let index = 0; index < 100; index++) {
      const child = { type: 'blockquote', content: [] };
      node.content = [child];
      node = child;
    }
    assert.throws(() => store.save(report), /слишком сложная/);
    const cyclic = newReport('Cycle');
    cyclic.extra = cyclic;
    assert.throws(() => validateReport(cyclic), /повторяющиеся/);
    const empty = newReport('Empty section');
    empty.doc.content[0].content = [];
    assert.throws(() => store.save(empty), /поддерживаемый отчёт/);
    assert.deepEqual(store.list(), []);
    // Reused immutable objects are valid; only cycles are rejected.
    const shared = newReport('Shared nodes');
    shared.doc.content[0].content = Array(3).fill({ type: 'paragraph' });
    store.save(shared);
  } finally { store.db.close(); }
});

test('OSR imports enforce file limits and cannot borrow private attachments from the local library', async () => {
  const directory = await mkdtemp(join(resolve('.verify'), 'untrusted-'));
  const store = new Store(':memory:');
  try {
    const path = join(directory, 'untrusted.osr');
    const report = newReport('Missing packaged asset');
    report.page.background.asset = store.addAsset(png).hash;
    const pack = { format: 'polya-osr', version: 1, report, assets: [] };
    await writeFile(path, JSON.stringify(pack));
    await assert.rejects(store.importReport(path), /отсутствует вложение/);
    pack.assets = [{ hash: report.page.background.asset, data: png.toString('base64') }, null];
    await writeFile(path, JSON.stringify(pack));
    await assert.rejects(store.importReport(path), /повреждённое вложение/);
    await writeFile(path, 'null');
    await assert.rejects(store.importReport(path), /Неподдерживаемая версия/);
    const { open } = await import('node:fs/promises');
    const file = await open(path, 'w');
    try { await file.truncate(projectLimit + 1); } finally { await file.close(); }
    await assert.rejects(store.importReport(path), /превышает 512/);
    assert.deepEqual(store.list(), []);
  } finally { store.db.close(); await rm(directory, { recursive: true, force: true }); }
});
