import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openVault } from '../desktop/database.mjs';
import { Investigations } from '../desktop/investigations.mjs';
import { Graphs } from '../desktop/graphs.mjs';
import { correctText, geminiKey, requestGemini, saveGeminiKey } from '../desktop/gemini.mjs';
import { GeminiWorkspace, workspaceOperation } from '../desktop/gemini-workspace.mjs';
import { EditorLibrary, editorLibraryPaths } from '../desktop/report-editor-library.mjs';
import { Store } from '../../ReportEditor/desktop/store.mjs';

function fixture(t) {
  const db = openVault(':memory:');
  const cases = new Investigations(db, randomBytes(32), randomUUID());
  const owner = { db, cases, graphs: new Graphs(cases) };
  saveGeminiKey(owner, 'test-gemini-key-123456789');
  t.after(() => db.close());
  return owner;
}
const response = parts => Response.json({ candidates: [{ finishReason: 'STOP', content: { role: 'model', parts } }] });
const call = (operation, input = {}, extra = {}) => ({ functionCall: { name: 'cerera', args: { operation, input_json: JSON.stringify(input) }, ...extra }, thoughtSignature: 'preserve-this-signature' });

test('new auth keys with dots and more than 256 characters are encrypted and sent intact by both Gemini features', async t => {
  const owner = fixture(t);
  const key = `AQ.${'synthetic_only-not_a_live_key_'.repeat(30)}.abc_DEF-123+/=`;
  assert.ok(key.length > 256);
  assert.equal(saveGeminiKey(owner, ` \n${key}\r\n`), true);
  assert.equal(geminiKey(owner), key);
  const payload = Buffer.from(owner.db.prepare("SELECT payload FROM settings WHERE id = 'gemini'").get().payload);
  assert.equal(payload.includes(key), false);
  const request = t.mock.method(globalThis, 'fetch', async (_url, init) => {
    assert.equal(init.headers['x-goog-api-key'], key);
    assert.equal(init.headers.Authorization, undefined);
    return response([{ text: '{"corrected":"Correct text."}' }]);
  });
  await requestGemini(geminiKey(owner), { contents: [{ parts: [{ text: 'Hello' }] }] });
  assert.equal(await correctText(geminiKey(owner), 'Correct text.'), 'Correct text.');
  assert.equal(request.mock.callCount(), 2);
});

test('credential validation rejects invalid header characters without replacing a saved key', t => {
  const owner = fixture(t), initial = geminiKey(owner);
  for (const raw of [undefined, 12345, '', 'too-short', 'AQ.key with spaces', 'AQ.key\nwith-newline', 'AQ.key\0control', 'AQ.key\u200bhidden', `AQ.${'x'.repeat(4094)}`]) {
    assert.throws(() => saveGeminiKey(owner, raw), /complete Gemini API key/);
    assert.equal(geminiKey(owner), initial);
  }
  const largest = `AQ.${'x'.repeat(4093)}`;
  assert.equal(saveGeminiKey(owner, largest), true);
  assert.equal(geminiKey(owner), largest);
  assert.equal(saveGeminiKey(owner, `AIza${'0'.repeat(35)}`), true);
  assert.equal(saveGeminiKey(owner, null), false);
  assert.equal(geminiKey(owner), '');
});

test('Gemini reads full report, edits through validated stores and retains thought signatures without exposing credentials', async t => {
  const owner = fixture(t), c = owner.cases.create({ title: 'Investigation' });
  const source = owner.graphs.records.save(c.id, 'source', null, { title: 'Original evidence' });
  const report = owner.graphs.records.save(c.id, 'report', null, { title: 'Report', fields: { subtitle: 'Keep subtitle' }, refs: [{ id: source.id }],
    flow: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Teh finding', marks: [{ type: 'bold' }] }] }] } });
  let turn = 0;
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    const body = JSON.parse(init.body);
    assert.equal(init.headers['x-goog-api-key'], 'test-gemini-key-123456789');
    assert.ok(!init.body.includes('test-gemini-key-123456789'));
    assert.ok(!init.body.includes(owner.cases.key.toString('hex')));
    if (++turn === 1) return response([call('get_record', { caseId: c.id, id: report.id }, { id: 'read-1' })]);
    assert.equal(body.contents[1].parts[0].thoughtSignature, 'preserve-this-signature');
    if (turn === 2) {
      const result = body.contents.at(-1).parts[0].functionResponse;
      assert.equal(result.id, 'read-1');
      assert.equal(result.response.flow.content[0].content[0].text, 'Teh finding');
      return response([call('update_record', { caseId: c.id, id: report.id, revision: report.revision, patch: { title: 'Corrected report' } })]);
    }
    return response([{ text: 'Название исправлено.' }]);
  });
  const agent = new GeminiWorkspace(() => owner);
  const result = await agent.send({ message: 'Исправь название отчёта', caseId: c.id });
  assert.equal(result.error, undefined);
  assert.equal(result.actions.length, 1);
  const updated = owner.graphs.records.get(c.id, report.id);
  assert.equal(updated.title, 'Corrected report');
  assert.deepEqual(updated.flow, report.flow);
  assert.deepEqual(updated.refs, report.refs);
  assert.equal(updated.fields.subtitle, 'Keep subtitle');
  assert.equal(agent.state().messages.length, 2);
});

test('advice mode rejects every write while allowing investigation reads; stale revisions never overwrite changes', t => {
  const owner = fixture(t), c = owner.cases.create({ title: 'Case' });
  const entry = owner.graphs.records.save(c.id, 'hypothesis', null, { title: 'Initial', fields: { reasoning: 'Keep this', confidence: 'High' } });
  assert.equal(workspaceOperation(owner, 'overview', {}, null, false).cases[0].id, c.id);
  assert.throws(() => workspaceOperation(owner, 'update_record', { caseId: c.id, id: entry.id, revision: entry.revision, patch: { title: 'No' } }, null, false), /advice mode/);
  const updated = workspaceOperation(owner, 'update_record', { caseId: c.id, id: entry.id, revision: entry.revision, patch: { fields: { reasoning: 'Improved' } } });
  assert.equal(updated.fields.confidence, 'High');
  assert.throws(() => workspaceOperation(owner, 'update_record', { caseId: c.id, id: entry.id, revision: entry.revision, patch: { title: 'Stale' } }), /record changed/);
  assert.throws(() => workspaceOperation(owner, 'get_record', { caseId: null, id: entry.id }), /not found/);
  assert.throws(() => workspaceOperation(owner, 'run_shell', {}), /Unknown/);
});

test('partial changes are reported after a network failure and are not executed again on the next turn', async t => {
  const owner = fixture(t);
  let turn = 0;
  t.mock.method(globalThis, 'fetch', async () => ++turn === 1 ? response([call('create_case', { title: 'Saved before failure' })]) : Promise.reject(new Error('offline')));
  const agent = new GeminiWorkspace(() => owner);
  const result = await agent.send({ message: 'Создай расследование' });
  assert.match(result.error, /Could not reach/);
  assert.equal(result.actions.length, 1);
  assert.equal(owner.cases.list().length, 1);
  assert.equal(agent.state().messages[1].reply.actions.length, 1);
});

test('cancellation and concurrent-send protection work during a pending network request', async t => {
  const owner = fixture(t);
  let started;
  const ready = new Promise(resolve => { started = resolve; });
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    started();
    return new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
  });
  const agent = new GeminiWorkspace(() => owner);
  const pending = agent.send({ message: 'Изучи материалы' });
  await ready;
  await assert.rejects(agent.send({ message: 'Ещё запрос' }), /current Gemini request/);
  assert.throws(() => agent.reset(), /Stop/);
  agent.cancel();
  const result = await pending;
  assert.match(result.error, /stopped or timed out/);
  assert.equal(agent.state().busy, false);
  agent.reset();
  assert.deepEqual(agent.state().messages, []);
});

test('late responses cannot access a different profile or mutate the old profile', async t => {
  const owner = fixture(t), other = fixture(t);
  let current = owner, release, started;
  const ready = new Promise(resolve => { started = resolve; });
  t.mock.method(globalThis, 'fetch', async () => { started(); return new Promise(resolve => { release = resolve; }); });
  const agent = new GeminiWorkspace(() => current);
  const pending = agent.send({ message: 'Создай кейс' });
  await ready; current = other;
  assert.deepEqual(agent.state().messages, []);
  release(response([call('create_case', { title: 'Must not be created' })]));
  assert.match((await pending).error, /profile changed/);
  assert.equal(owner.cases.list().length, 0);
  assert.equal(other.cases.list().length, 0);
});

test('Gemini handles quota errors, blocked/incomplete answers and malformed tools without local writes', async t => {
  const owner = fixture(t), agent = new GeminiWorkspace(() => owner);
  const mock = t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 429 }));
  assert.match((await agent.send({ message: 'Проверь' })).error, /quota/);
  mock.mock.mockImplementation(async () => Response.json({ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [call('create_case', { title: 'No' })] } }] }));
  assert.match((await agent.send({ message: 'Проверь' })).error, /complete answer/);
  let round = 0;
  mock.mock.mockImplementation(async (_url, init) => {
    if (++round === 1) return response([{ functionCall: { name: 'cerera', args: { operation: 'create_case', input_json: '{invalid' } } }]);
    assert.ok(JSON.parse(init.body).contents.at(-1).parts[0].functionResponse.response.error);
    return response([{ text: 'Не удалось выполнить операцию.' }]);
  });
  assert.equal((await agent.send({ message: 'Проверь' })).actions.length, 0);
  assert.equal(owner.cases.list().length, 0);
});

test('graph operations preserve revision checks and attachment reads return explicit text chunks', t => {
  const owner = fixture(t), c = owner.cases.create({ title: 'Graph case' });
  const graph = workspaceOperation(owner, 'create_graph', { caseId: c.id, title: 'Board' });
  const changed = workspaceOperation(owner, 'update_graph', { caseId: c.id, id: graph.id, revision: graph.revision, title: 'Renamed board' });
  assert.equal(changed.title, 'Renamed board');
  assert.throws(() => workspaceOperation(owner, 'update_graph', { caseId: c.id, id: graph.id, revision: graph.revision }), /record changed/);
  const [file] = owner.graphs.assets.add(c.id, [{ name: 'notes.txt', data: Buffer.from('x'.repeat(25000)) }]);
  const first = workspaceOperation(owner, 'read_file', { caseId: c.id, id: file.id });
  assert.equal(first.text.length, 20000); assert.equal(first.totalCharacters, 25000);
  assert.equal(workspaceOperation(owner, 'read_file', { caseId: c.id, id: file.id, offset: 20000 }).text.length, 5000);
});

test('editor reports retain formatting, reject stale saves across connections and can be copied', t => {
  const directory = mkdtempSync(join(tmpdir(), 'cerera-gemini-editor-'));
  const path = join(directory, 'reports.sqlite'), store = new Store(path);
  t.after(() => { store.db.close(); rmSync(directory, { recursive: true, force: true }); });
  const report = { id: randomUUID(), title: 'Editor report', folder: '', updated: 0, page: { format: 'A4' }, fonts: [],
    doc: { type: 'doc', content: [{ type: 'sheetSection', attrs: { kind: 'body' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Original text', marks: [{ type: 'bold' }] }] }] }] } };
  report.updated = store.save(report);
  const library = new EditorLibrary(Store, { Polya: path });
  assert.deepEqual(library.libraries(), ['Polya']);
  const updated = library.execute('update_editor_report', { library: 'Polya', id: report.id, updated: report.updated, patch: { title: 'Improved title' } });
  assert.ok(updated.updated > report.updated);
  assert.deepEqual(store.get(report.id).doc, report.doc);
  assert.throws(() => store.save(report), /Gemini/);
  assert.throws(() => library.execute('update_editor_report', { library: 'Polya', id: report.id, updated: report.updated, patch: { title: 'Stale' } }), /report changed/);
  const copy = library.execute('copy_editor_report', { library: 'Polya', id: report.id });
  assert.notEqual(copy.id, report.id);
  assert.deepEqual(store.get(copy.id).doc, report.doc);
  const template = library.execute('save_editor_template', { library: 'Polya', name: 'Report template', kind: 'report', payload: report });
  assert.equal(library.execute('list_editor_templates', { library: 'Polya' })[0].id, template.id);
  const image = store.addAsset(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+c5KsAAAAASUVORK5CYII=', 'base64'));
  assert.equal(library.execute('read_editor_asset', { library: 'Polya', id: image.hash }).inlineData.mimeType, 'image/png');
  assert.throws(() => library.execute('get_editor_report', { library: '../../other.sqlite', id: report.id }), /unavailable/);
  assert.deepEqual(editorLibraryPaths(directory, null, true), {});
});
