import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { Accounts } from '../desktop/accounts.mjs';
import { seal, unseal } from '../desktop/crypto.mjs';
import { copyCaseResources, createBackup, exportCase, importCase, restoreBackup } from '../desktop/workspace-archive.mjs';
import { renderDocument } from '../desktop/workspace-documents.mjs';
import { correctText, geminiKey, saveGeminiKey } from '../desktop/gemini.mjs';

const password = 'A test password only';

function environment(context) {
  const root = mkdtempSync(join(tmpdir(), 'cerera-test-'));
  const key = randomBytes(32);
  const protection = {
    async encrypt(value) { return seal(key, 'test protection', Buffer.from(value)); },
    async decrypt(value) { return unseal(key, 'test protection', value).toString(); },
  };
  let accounts;
  context.after(() => { accounts?.close(); rmSync(root, { recursive: true, force: true }); });
  return { root, reopen: () => {
    accounts?.close();
    accounts = new Accounts(root, protection);
    return accounts;
  } };
}

const credentials = (username) => ({ username, password });
const registration = (username) => ({ ...credentials(username), confirmPassword: password });

test('subcases keep their own records and map positions after reopening and parent trash/restore', async (context) => {
  const env = environment(context);
  let accounts = env.reopen();
  await accounts.register(registration('SubcaseAnalyst'));
  let { cases, graphs } = accounts.requireSession();
  const parent = cases.create({ title: 'Main case' });
  const child = cases.create({ title: 'Ownership', parentId: parent.id });
  const sibling = cases.create({ title: 'Payments', parentId: parent.id });
  const nested = cases.create({ title: 'Director', parentId: child.id });
  graphs.records.save(child.id, 'report', null, { title: 'Ownership report' });
  cases.moveMany([{ id: child.id, x: 63, y: 58 }]);
  assert.notDeepEqual([child.x, child.y], [sibling.x, sibling.y]);
  assert.deepEqual(graphs.records.list(parent.id, 'report'), []);
  assert.throws(() => cases.create({ title: 'Invalid', parentId: 'missing' }), /not found/);
  cases.change(parent.id, 'delete');
  assert.throws(() => cases.dashboard(nested.id), /Restore/);
  assert.throws(() => cases.change(child.id, 'open'), /Restore/);
  assert.throws(() => cases.create({ title: 'Hidden', parentId: child.id }), /Restore/);
  assert.throws(() => graphs.records.list(child.id, 'report'), /Restore/);
  assert.deepEqual(graphs.records.search('Ownership'), []);
  assert.deepEqual(cases.listAvailable(), []);
  cases.change(parent.id, 'restore');
  assert.equal(graphs.records.search('Ownership report').length, 1);
  assert.equal(cases.dashboard(nested.id).item.parentId, child.id);
  accounts = env.reopen();
  await accounts.signIn(credentials('SubcaseAnalyst'));
  ({ cases, graphs } = accounts.requireSession());
  assert.equal(cases.get(child.id).parentId, parent.id);
  assert.deepEqual([cases.get(child.id).x, cases.get(child.id).y], [63, 58]);
  assert.equal(graphs.records.list(child.id, 'report')[0].title, 'Ownership report');
  assert.equal(cases.descendants(parent.id).length, 3);
});

test('duplicate, case export and workspace backup remap the complete subcase tree and scoped content', async (context) => {
  const accounts = environment(context).reopen();
  await accounts.register(registration('SubcaseArchives'));
  const { cases, graphs } = accounts.requireSession();
  const root = cases.create({ title: 'Root' });
  const child = cases.create({ title: 'Child', parentId: root.id });
  const nested = cases.create({ title: 'Nested', parentId: child.id });
  graphs.create(child.id, 'Child graph');
  graphs.records.save(nested.id, 'report', null, { title: 'Nested report' });
  cases.moveMany([{ id: child.id, x: 71, y: 44 }]);
  cases.change(nested.id, 'delete');
  const copy = cases.change(root.id, 'duplicate', null, (from, to) => copyCaseResources(graphs, from, to));
  const imported = importCase(graphs, exportCase(graphs, root.id));
  for (const target of [copy, imported]) {
    const children = cases.descendants(target.id);
    const copiedChild = children.find(item => item.title === 'Child');
    const copiedNested = children.find(item => item.title === 'Nested');
    assert.equal(children.length, 2);
    assert.notEqual(copiedChild.id, child.id);
    assert.equal(copiedChild.parentId, target.id);
    assert.deepEqual([copiedChild.x, copiedChild.y], [71, 44]);
    assert.equal(copiedNested.parentId, copiedChild.id);
    assert.ok(copiedNested.deletedAt);
    assert.equal(graphs.list(copiedChild.id)[0].title, 'Child graph');
    cases.change(copiedNested.id, 'restore');
    assert.equal(graphs.records.list(copiedNested.id, 'report')[0].title, 'Nested report');
  }
  const standalone = importCase(graphs, exportCase(graphs, child.id));
  assert.equal(standalone.parentId, null);
  assert.equal(cases.descendants(standalone.id).length, 1);
  const restored = await restoreBackup(graphs, await createBackup(graphs, password), password);
  const restoredIds = new Set(restored.cases.map(item => item.id));
  for (const item of restored.cases) if (item.parentId) assert.ok(restoredIds.has(item.parentId));
  assert.equal(restored.cases.filter(item => item.parentId).length, cases.list().filter(item => item.parentId).length / 2);
});

test('malformed archived case hierarchies roll back without creating partial cases', async (context) => {
  const accounts = environment(context).reopen();
  await accounts.register(registration('SubcaseValidation'));
  const { cases, graphs } = accounts.requireSession();
  const root = cases.create({ title: 'Root' });
  const child = cases.create({ title: 'Child', parentId: root.id });
  const archive = JSON.parse(exportCase(graphs, root.id));
  const count = cases.list().length;
  for (const parentId of ['missing', child.id]) {
    const invalid = structuredClone(archive);
    invalid.subcases[0].item.parentId = parentId;
    assert.throws(() => importCase(graphs, Buffer.from(JSON.stringify(invalid))), /missing item|hierarchy/);
    assert.equal(cases.list().length, count);
  }
});

test('invalid remembered sessions are revoked without blocking manual sign-in', async (context) => {
  const env = environment(context);
  const accounts = env.reopen();
  await accounts.register(registration('SessionValidation'));
  const { id } = accounts.requireSession().account;
  accounts.signOut();
  const expires = Date.now() + 60_000;
  for (const saved of [null, [], {}, { id, expires, key: 123 }, { id, expires, key: 'bad' },
    { id, expires: 0, key: randomBytes(32).toString('base64') },
    { id, expires, key: randomBytes(32).toString('base64') }]) {
    const token = await accounts.deviceProtection.encrypt(JSON.stringify(saved));
    accounts.registry.prepare('INSERT OR REPLACE INTO remembered_session VALUES (1, ?)').run(token);
    assert.equal(await accounts.resume(), null);
    assert.equal(accounts.registry.prepare('SELECT count(*) AS n FROM remembered_session').get().n, 0);
    assert.throws(() => accounts.requireSession(), /Sign in/);
  }
  assert.equal((await accounts.signIn(credentials('SessionValidation'))).username, 'SessionValidation');
});

test('hypotheses retain reasoning, source notes, confidence and evidence roles after reopening', async (context) => {
  const env = environment(context);
  let accounts = env.reopen();
  await accounts.register(registration('HypothesisNotes'));
  let { cases, graphs } = accounts.requireSession();
  const investigation = cases.create({ title: 'Hypothesis investigation' });
  const supporting = graphs.records.save(investigation.id, 'source', null, { title: 'Registry entry' });
  const contradicting = graphs.records.save(investigation.id, 'source', null, { title: 'Different owner' });
  const hypotheses = ['Unverified', 'Confirmed', 'Rejected'].map(status => graphs.records.save(investigation.id, 'hypothesis', null, {
    title: `Shared ownership — ${status}`, description: 'The sites share an owner.',
    fields: { status, reasoning: 'Matching registration details.', confidence: 'Medium', sources: 'https://example.test/registry\nArchive, page 12' },
    refs: [{ id: supporting.id, role: 'support' }, { id: contradicting.id, role: 'contradict' }],
  }));
  accounts = env.reopen();
  await accounts.signIn(credentials('HypothesisNotes'));
  ({ graphs } = accounts.requireSession());
  for (const hypothesis of hypotheses) {
    const reopened = graphs.records.get(investigation.id, hypothesis.id);
    assert.deepEqual(reopened.fields, hypothesis.fields);
    assert.deepEqual(reopened.refs, hypothesis.refs);
    assert.equal(reopened.description, hypothesis.description);
  }
  assert.ok(graphs.records.search('Archive', investigation.id).some(item => item.id === hypotheses[0].id));
});

test('hypothesis PDF content transfers as an editable snapshot to new and existing reports', async (context) => {
  const accounts = environment(context).reopen();
  await accounts.register(registration('HypothesisReports'));
  const { cases, graphs } = accounts.requireSession();
  const investigation = cases.create({ title:'Hypothesis reports' });
  const other = cases.create({ title:'Other investigation' });
  const records = graphs.records;
  const evidence = records.save(investigation.id, 'source', null, { title:'Registry <entry>', fields:{ url:'https://example.test/registry' }, description:'Original evidence' });
  const source = records.save(investigation.id, 'hypothesis', null, { title:'Shared ownership', description:'An owner <script> is shared.',
    fields:{ status:'Investigating', confidence:'Medium', reasoning:'Matching addresses\nSecond observation', sources:'Archive, page 12', supporting:'Same director', contradicting:'Different dates', next:'Check registry' },
    refs:[{ id:evidence.id, role:'support' }] });
  const before = records.get(investigation.id, source.id);
  const document = renderDocument(investigation.id, source, graphs, {}, true, 'ru');
  for (const value of ['На проверке','Почему возникла эта мысль','Archive, page 12','https://example.test/registry','Check registry']) assert.ok(document.html.includes(value));
  assert.match(document.html, /&lt;script&gt;/);
  assert.doesNotMatch(document.html, /<script>/);
  assert.match(renderDocument(investigation.id, source, graphs, {}, true, 'en').html, /Why this idea came up/);
  const copy = records.transferHypothesis(investigation.id, source.id);
  assert.equal(copy.kind, 'report');
  assert.equal(copy.fields.reportMode, 'flow');
  assert.deepEqual(copy.refs, source.refs);
  assert.equal(renderDocument(investigation.id, copy, graphs).html, document.html);
  const target = records.save(investigation.id, 'report', null, { title:'Main report', fields:{ reportMode:'flow' },
    flow:{ type:'doc', content:[{ type:'paragraph', content:[{ type:'text', text:'Existing findings' }] }] } });
  const appended = records.transferHypothesis(investigation.id, source.id, target.id);
  assert.deepEqual(appended.flow.content[0], target.flow.content[0]);
  assert.equal(appended.flow.content[1].type, 'pageBreak');
  assert.deepEqual(appended.flow.content.slice(2), copy.flow.content);
  records.save(investigation.id, 'report', copy.id, { ...copy, flow:{ type:'doc', content:[{ type:'paragraph', content:[{ type:'text', text:'Edited copy' }] }] } });
  assert.deepEqual(records.get(investigation.id, source.id), before);
  const foreign = records.save(other.id, 'report', null, { title:'Foreign', fields:{ reportMode:'flow' }, flow:{ type:'doc', content:[{ type:'paragraph' }] } });
  assert.throws(() => records.transferHypothesis(other.id, source.id), /not found/);
  assert.throws(() => records.transferHypothesis(investigation.id, source.id, foreign.id), /not found/);
  assert.throws(() => records.transferHypothesis(investigation.id, source.id, evidence.id), /writing report/);
  records.change(investigation.id, source.id, 'delete');
  assert.throws(() => records.transferHypothesis(investigation.id, source.id), /Choose a hypothesis/);
  assert.throws(() => renderDocument(investigation.id, records.get(investigation.id, source.id), graphs), /Choose a document/);
});

test('dossiers transfer editable content, citations, attachments and graph snapshots without changing the source', async context => {
  const accounts = environment(context).reopen();
  await accounts.register(registration('DossierReports'));
  const { cases, graphs } = accounts.requireSession(), records = graphs.records;
  const investigation = cases.create({ title: 'Dossier reports' }), other = cases.create({ title: 'Other' });
  const evidence = records.save(investigation.id, 'source', null, { title: 'Registry', fields: { url: 'https://example.test/registry' }, description: 'Verified source' });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
  const [image, file] = graphs.assets.add(investigation.id, [{ name: 'Photo.png', data: png }, { name: 'Evidence.txt', data: Buffer.from('Original evidence') }]);
  const graph = graphs.create(investigation.id, 'Connections');
  const source = records.save(investigation.id, 'dossier', null, { title: 'Company dossier', description: 'Summary <script>', tags: 'company', folder: 'Dossiers',
    refs: [{ id: evidence.id, role: 'related' }], files: [file.id], blocks: [
      { id: 'heading', kind: 'heading', text: 'Owners', level: 1 },
      { id: 'text', kind: 'markdown', text: '**Иван**\n\n| Name | Role |\n| --- | --- |\n| Иван | Director |\n\n- Verified' },
      { id: 'citation', kind: 'source', ref: evidence.id }, { id: 'image', kind: 'image', ref: image.id, text: 'Subject photo' },
      { id: 'file', kind: 'file', ref: file.id }, { id: 'graph', kind: 'graph', ref: graph.id },
    ] });
  const before = records.get(investigation.id, source.id);
  const diagrams = { [graph.id]: `data:image/png;base64,${png.toString('base64')}` };
  const copy = records.transferDossier(investigation.id, source.id, null, 'ru', diagrams);
  assert.equal(copy.fields.reportMode, 'flow');
  assert.equal(copy.flow.content.filter(node => node.type === 'reportImage').length, 2);
  assert.ok(copy.flow.content.some(node => node.type === 'table'));
  assert.deepEqual(copy.refs, source.refs); assert.deepEqual(copy.files, source.files);
  const output = renderDocument(investigation.id, copy, graphs);
  for (const value of ['Owners', 'Иван', '<table>', '<strong>', 'https://example.test/registry', 'Subject photo', 'Connections', 'Evidence.txt', '&lt;script&gt;']) assert.ok(output.html.includes(value), value);
  const target = records.save(investigation.id, 'report', null, { title: 'Existing', fields: { reportMode: 'flow' }, refs: source.refs, files: source.files,
    flow: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Keep this' }] }] } });
  const appended = records.transferDossier(investigation.id, source.id, target.id, 'ru', diagrams);
  assert.deepEqual(appended.flow.content[0], target.flow.content[0]);
  assert.equal(appended.flow.content[1].type, 'pageBreak');
  assert.equal(appended.refs.length, 1); assert.equal(appended.files.length, 1);
  assert.deepEqual(records.get(investigation.id, source.id), before);
  const imported = importCase(graphs, exportCase(graphs, investigation.id));
  const importedCopy = records.list(imported.id, 'report').find(item => item.title === copy.title);
  assert.match(renderDocument(imported.id, importedCopy, graphs).html, /Subject photo/);
  const count = graphs.assets.list(investigation.id).length;
  const oversized = records.save(investigation.id, 'report', null, { title: 'Full report', fields: { reportMode: 'flow' }, flow: { type: 'doc', content: Array.from({ length: 50 }, () => ({ type: 'reportImage', attrs: { asset: image.id } })) }, files: Array.from({ length: 50 }, (_, i) => graphs.assets.add(investigation.id, [{ name: `file${i}`, data: Buffer.from('a') }])[0].id) });
  assert.throws(() => records.transferDossier(investigation.id, source.id, oversized.id, 'ru', diagrams), /too many items/);
  assert.equal(graphs.assets.list(investigation.id).length, count + 50);
  assert.throws(() => records.transferDossier(other.id, source.id), /not found/);
  assert.throws(() => records.transferDossier(investigation.id, source.id, evidence.id), /writing report/);
  assert.throws(() => records.transferDossier(investigation.id, source.id, null, 'ru', { [graph.id]: 'invalid' }), /valid graph image/);
  records.change(investigation.id, source.id, 'delete');
  assert.throws(() => records.transferDossier(investigation.id, source.id), /Choose a dossier/);
});

test('workspace search finds words across inline formatting without joining separate paragraphs', async (context) => {
  const accounts = environment(context).reopen();
  await accounts.register(registration('SearchFormatting'));
  const { cases, graphs } = accounts.requireSession();
  const item = cases.create({ title: 'Search fixture' });
  const report = graphs.records.save(item.id, 'report', null, {
    title: 'Formatted report', fields: { reportMode: 'flow' },
    flow: { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Опера', marks: [{ type: 'bold' }] }, { type: 'text', text: 'ция Север' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Другой абзац' }] },
    ] },
  });
  assert.deepEqual(graphs.records.search('операция север', item.id).map(result => result.id), [report.id]);
  assert.deepEqual(graphs.records.search('севердругой', item.id), []);
});

test('source dates reject nonexistent calendar days and accept leap years', async (context) => {
  const accounts = environment(context).reopen();
  await accounts.register(registration('CalendarDates'));
  const { cases, graphs } = accounts.requireSession();
  const item = cases.create({ title: 'Source dates' });
  for (const key of ['collected', 'published']) {
    for (const value of ['2026-02-31', '2025-02-29', '2026-04-31', '2026-13-01']) {
      assert.throws(() => graphs.records.save(item.id, 'source', null, { title: 'Invalid date', fields: { [key]: value } }), /valid source date/);
    }
  }
  const source = graphs.records.save(item.id, 'source', null, { title: 'Leap day', fields: { collected: '2024-02-29', published: '2026-12-02' } });
  assert.equal(source.fields.collected, '2024-02-29');
  assert.equal(source.fields.published, '2026-12-02');
});

test('interface language persists per account and legacy profiles default to English',async(context)=>{
  const env=environment(context);let accounts=env.reopen();
  await accounts.register({...registration('RussianUser'),language:'ru'});
  assert.equal(accounts.profile().preferences.language,'ru');
  accounts.signOut();await accounts.register(registration('EnglishUser'));
  assert.equal(accounts.profile().preferences.language,'en');
  accounts.preferences({language:'invalid'});assert.equal(accounts.profile().preferences.language,'en');
  accounts=env.reopen();await accounts.signIn(credentials('RussianUser'));assert.equal(accounts.profile().preferences.language,'ru');
  const {db,cases}=accounts.requireSession();const legacy={...accounts.profile().preferences};delete legacy.language;
  db.prepare("UPDATE settings SET payload = ? WHERE id = 'appearance'").run(cases.encode('settings:appearance',legacy));
  assert.equal(accounts.profile().preferences.language,'en');
});

test('Systematisation transfers an editable full document to new and existing Reports without changing the source', async (context) => {
  const accounts = environment(context).reopen();
  await accounts.register(registration('TransferAuthor'));
  const { cases, graphs } = accounts.requireSession();
  const first = cases.create({ title:'First case' });
  const other = cases.create({ title:'Other case' });
  const records = graphs.records;
  const source = records.save(first.id, 'dossier', null, { title:'Организация Пример', fields:{ sysTemplate:'company', sysData:JSON.stringify({
    main:{ name:'Привет', trading:'Банк привет\nАлександр', registration:'ИНН 12312541212', jurisdiction:'Украина', website:'donbasskings' },
    addresses:[{ address:'Луганск', email:'luganterrs' }], people:[{ name:'Птушкин Игорь Валерьевич', role:'Директор', contact:'телеграм его' }, { name:'Птушкина Алена Ивановна', role:'Просто крутая', contact:'телеграм ее' }],
  }) } });
  const before = structuredClone(source);
  const transferred = records.transferSystematisation(first.id, source.id);
  assert.equal(transferred.kind, 'report');
  assert.equal(transferred.fields.reportMode, 'flow');
  assert.equal(transferred.fields.reportStyle, 'systematisation');
  assert.equal(transferred.flow.content.filter(node => node.type === 'heading').length, 3);
  const table = transferred.flow.content.find(node => node.type === 'table');
  assert.equal(table.content.length, 3);
  assert.equal(table.content[0].content.length, 3, 'omit unfilled columns');
  const output = renderDocument(first.id, transferred, graphs);
  const original = renderDocument(first.id, source, graphs);
  assert.equal(output.html, original.html, 'copy must match the full original page');
  assert.match(output.html, /<li><p>Банк привет/);
  assert.match(output.html, /Птушкина Алена Ивановна/);
  assert.match(output.html, /Адреса и контакты/);
  assert.doesNotMatch(output.html, /CERERA \/ SYSTEMATISATION/);
  assert.deepEqual(records.get(first.id, source.id), before);
  const edited = records.save(first.id, 'report', transferred.id, { ...transferred, flow:{ ...transferred.flow, content:[...transferred.flow.content, { type:'paragraph', content:[{ type:'text', text:'Редактируемая заметка' }] }] } });
  const appended = records.transferSystematisation(first.id, source.id, edited.id);
  assert.equal(appended.flow.content.filter(node => node.type === 'table').length, 2);
  assert.equal(appended.flow.content.filter(node => node.type === 'pageBreak').length, 1);
  assert.match(renderDocument(first.id, appended, graphs).html, /Редактируемая заметка/);
  assert.throws(() => records.transferSystematisation(other.id, source.id), /not found/);
  const foreign = records.save(other.id, 'report', null, { title:'Foreign report', fields:{ reportMode:'flow' }, flow:{ type:'doc', content:[{ type:'paragraph' }] } });
  assert.throws(() => records.transferSystematisation(first.id, source.id, foreign.id), /not found/);
  assert.throws(() => records.transferSystematisation(first.id, source.id, source.id), /writing report/);
  const imported = importCase(graphs, exportCase(graphs, first.id));
  const copy = records.list(imported.id, 'report').find(item => item.title === transferred.title);
  assert.deepEqual(copy.flow, appended.flow);
  records.change(first.id, source.id, 'delete');
  assert.throws(() => records.transferSystematisation(first.id, source.id), /Choose a Systematisation/);
});

test('free canvas text preserves formatting, bounds, links and reconnects through save, duplication and archives', async (context) => {
  const env = environment(context);
  let accounts = env.reopen();
  await accounts.register(registration('TextDesigner'));
  const { cases, graphs } = accounts.requireSession();
  const item = cases.create({ title: 'Formatted canvas' });
  const graph = graphs.create(item.id, 'Typography');
  const textStyle = { fontFamily: 'Georgia', fontSize: 28, bold: true, italic: true, underline: true, align: 'center', lineHeight: 1.5, color: '#b02040', highlight: '#fff2a8' };
  const textRanges = [{ from: 0, to: 6, color: '#5286ff', highlight: '#ffe082' }, { from: 7, to: 10, highlight: 'none' }];
  const base = { kind: 'label', position: { x: 80, y: 120 }, label: 'Первая строка\nВторая строка '.repeat(16).trim(), description: '', entityType: '', width: 420, height: 190, textStyle, textRanges, locked: false, url: 'https://example.org/evidence' };
  const snapshot = { nodes: [{ ...base, id: 'one' }, { ...base, id: 'two' }, { ...base, id: 'three' }], edges: [{ id: 'connection', source: 'one', target: 'two', sourceSide: 'left', targetSide: 'right', style: 'curved', direction: 'both', dashed: true, label: 'Evidence' }], viewport: { x: 0, y: 0, zoom: 1 } };
  const saved = graphs.save(item.id, graph.id, { title: graph.title, revision: 0, snapshot });
  assert.deepEqual(graphs.get(item.id, graph.id).snapshot, { ...snapshot, snap: false });
  for (const invalid of [{ fontFamily: 'url(file:///secret)' }, { fontSize: 1000 }, { color: 'red; background:url(file:///secret)' }, { highlight: '<script>' }, { lineHeight: 0 }]) {
    assert.throws(() => graphs.save(item.id, graph.id, { title: graph.title, revision: saved.revision, snapshot: { ...snapshot, nodes: [{ ...base, id: 'one', textStyle: { ...textStyle, ...invalid } }] } }), /text formatting|coordinates or size/);
  }
  assert.throws(() => graphs.save(item.id, graph.id, { title: graph.title, revision: saved.revision, snapshot: { ...snapshot, nodes: [{ ...base, id: 'one', url: 'javascript:alert(1)' }] } }), /HTTP|HTTPS/);
  const reconnected = { ...snapshot, edges: [{ ...snapshot.edges[0], target: 'three' }] };
  graphs.save(item.id, graph.id, { title: graph.title, revision: saved.revision, snapshot: reconnected });
  const duplicate = cases.change(item.id, 'duplicate', null, (source, target) => graphs.copyCase(source, target));
  const copy = graphs.get(duplicate.id, graphs.list(duplicate.id)[0].id);
  assert.deepEqual(copy.snapshot.nodes, snapshot.nodes);
  assert.deepEqual(copy.snapshot.nodes[0].textRanges, textRanges);
  assert.deepEqual(copy.snapshot.edges, reconnected.edges);
  const imported = importCase(graphs, exportCase(graphs, item.id));
  assert.deepEqual(graphs.get(imported.id, graphs.list(imported.id)[0].id).snapshot.edges, reconnected.edges);
  assert.deepEqual(graphs.get(imported.id, graphs.list(imported.id)[0].id).snapshot.nodes.map(node => node.textStyle), [textStyle, textStyle, textStyle]);
  accounts = env.reopen();
  await accounts.signIn(credentials('TextDesigner'));
  assert.deepEqual(accounts.requireSession().graphs.get(item.id, graph.id).snapshot, { ...reconnected, snap: false });
});

test('encrypted record counts avoid report bodies and stay current after edits, trash, imports and legacy backfill', async (context) => {
  const accounts = environment(context).reopen();
  await accounts.register(registration('FastCounts'));
  const { cases, graphs } = accounts.requireSession();
  const item = cases.create({ title: 'Counts case' });
  const other = cases.create({ title: 'Other counts case' });
  const records = graphs.records;
  const report = records.save(item.id, 'report', null, { title: 'Encrypted report title', blocks: [{ id: 'text', kind: 'markdown', text: 'Private report body' }] });
  const source = records.save(item.id, 'source', null, { title: 'Source' });
  records.save(other.id, 'report', null, { title: 'Another case' });
  const empty = { entity: 0, source: 0, dossier: 0, report: 0, hypothesis: 0 };
  assert.deepEqual(records.counts(item.id), { ...empty, report: 1, source: 1 });
  records.change(item.id, report.id, 'delete');
  assert.deepEqual(records.counts(item.id), { ...empty, source: 1 });
  records.change(item.id, report.id, 'restore');
  records.change(item.id, source.id, 'duplicate');
  assert.deepEqual(records.counts(item.id), { ...empty, report: 1, source: 2 });

  // Simulate pre-migration records and prove only their first count decrypts the body.
  cases.db.prepare('UPDATE workspace_records SET summary = NULL WHERE case_id = ?').run(item.id);
  const decode = cases.decode.bind(cases);
  let bodyReads = 0;
  cases.decode = (scope, payload) => {
    if (scope.startsWith('workspace-record:')) bodyReads++;
    return decode(scope, payload);
  };
  assert.deepEqual(records.counts(item.id), { ...empty, report: 1, source: 2 });
  assert.equal(bodyReads, 3);
  bodyReads = 0;
  assert.deepEqual(records.counts(item.id), { ...empty, report: 1, source: 2 });
  assert.equal(bodyReads, 0);
  const row = cases.db.prepare('SELECT summary FROM workspace_records WHERE id = ?').get(report.id);
  assert.equal(Buffer.from(row.summary).includes(Buffer.from('deletedAt')), false);

  const imported = importCase(graphs, exportCase(graphs, item.id));
  assert.deepEqual(records.counts(imported.id), { ...empty, report: 1, source: 2 });
  cases.change(item.id, 'delete');
  assert.throws(() => records.counts(item.id), /Restore this investigation/);
});

test('Systematisation drafts survive encrypted storage, duplication, case archives and backup restore', async (context) => {
  const env = environment(context);
  const accounts = env.reopen();
  await accounts.register(registration('StructuredAuthor'));
  const { cases, graphs } = accounts.requireSession();
  const investigation = cases.create({ title: 'Structured case' });
  const fields = { sysTemplate: 'company', sysData: JSON.stringify({ main: { name: 'Компания Пример' }, people: [{ name: 'Иван Петров', role: 'Директор' }] }) };
  const saved = graphs.records.save(investigation.id, 'dossier', null, { title: 'Company dossier', fields });
  assert.equal(graphs.records.search('Иван Петров', investigation.id)[0].id, saved.id);
  const duplicate = graphs.records.change(investigation.id, saved.id, 'duplicate');
  assert.deepEqual(duplicate.fields, saved.fields);
  const imported = importCase(graphs, exportCase(graphs, investigation.id));
  assert.deepEqual(graphs.records.list(imported.id, 'dossier')[0].fields, saved.fields);
  const backup = await createBackup(graphs, password);
  await restoreBackup(graphs, backup, password);
  assert.equal(graphs.records.get(investigation.id, saved.id).fields.sysData, saved.fields.sysData);
  const storedFiles = readdirSync(env.root).filter(name => name.endsWith('.sqlite'));
  for (const name of storedFiles) assert.equal(readFileSync(join(env.root, name)).includes(Buffer.from('Иван Петров')), false);
  const reopened = env.reopen();
  await reopened.signIn({ ...credentials('StructuredAuthor'), remember: false });
  const stored = reopened.requireSession().graphs.records.get(investigation.id, saved.id);
  assert.deepEqual(stored.fields, saved.fields);
});

test('custom Systematisation types stay profile scoped and report snapshots survive edits, deletion, transfer and archives', async (context) => {
  const env = environment(context);
  let accounts = env.reopen();
  await accounts.register(registration('CustomCardAuthor'));
  let { cases, graphs } = accounts.requireSession();
  const investigation = cases.create({ title: 'Custom cards case' });
  const schema = { id: 'custom-vehicle', title: 'Транспорт', description: 'Мой вид карточки', icon: 'custom', sections: [
    { id: 'details', title: 'Сведения об автомобиле', fields: [['vin', 'VIN']] },
    { id: 'owners', title: 'История владельцев', columns: [['name', 'Владелец']] },
  ] };
  const type = graphs.records.save(null, 'template', null, { title: schema.title, fields: { target: 'dossier', sysSchema: JSON.stringify(schema) } });
  const saved = graphs.records.save(investigation.id, 'dossier', null, { title: 'Мой автомобиль', fields: { sysTemplate: schema.id, sysSchema: type.fields.sysSchema, sysData: JSON.stringify({ details: { vin: 'VIN-SECRET-123' }, owners: [{ name: 'Иван' }] }) } });
  const editedSchema = { ...schema, title: 'Переименованный вид', sections: [{ id: 'other', title: 'Новый раздел', fields: [['other', 'Другое поле']] }] };
  graphs.records.save(null, 'template', type.id, { ...type, title: editedSchema.title, fields: { ...type.fields, sysSchema: JSON.stringify(editedSchema) } });
  graphs.records.change(null, type.id, 'delete');
  const snapshot = graphs.records.get(investigation.id, saved.id);
  assert.deepEqual(JSON.parse(snapshot.fields.sysSchema), schema);
  assert.match(renderDocument(investigation.id, snapshot, graphs).html, /VIN-SECRET-123/);
  const report = graphs.records.transferSystematisation(investigation.id, saved.id, null, 'ru');
  assert.match(JSON.stringify(report.flow), /История владельцев/);
  assert.match(JSON.stringify(report.flow), /VIN-SECRET-123/);
  const duplicate = graphs.records.change(investigation.id, saved.id, 'duplicate');
  assert.deepEqual(duplicate.fields, saved.fields);
  const imported = importCase(graphs, exportCase(graphs, investigation.id));
  assert.deepEqual(graphs.records.list(imported.id, 'dossier')[0].fields, saved.fields);
  graphs.records.change(null, type.id, 'restore');
  const backup = await createBackup(graphs, password);
  const restored = await restoreBackup(graphs, backup, password);
  assert.equal(restored.library, 1);
  assert.equal(graphs.records.list(null, 'template').filter(value => value.fields.sysSchema).length, 2);
  accounts = env.reopen();
  await accounts.signIn(credentials('CustomCardAuthor'));
  ({ cases, graphs } = accounts.requireSession());
  assert.deepEqual(graphs.records.get(investigation.id, saved.id).fields, saved.fields);
  assert.equal(graphs.records.list(null, 'template').length, 2);
  assert.equal(graphs.records.search('VIN-SECRET-123').some(item => item.id === saved.id), true);
  for (const name of readdirSync(env.root).filter(name => /\.sqlite(?:-wal)?$/.test(name))) assert.equal(readFileSync(join(env.root, name)).includes(Buffer.from('VIN-SECRET-123')), false);
  await accounts.signOut();
  await accounts.register(registration('OtherCardAuthor'));
  assert.deepEqual(accounts.requireSession().graphs.records.list(null, 'template'), []);
});

test('freeform pages preserve geometry, links and image backgrounds when exported and restored', async (context) => {
  const accounts = environment(context).reopen();
  await accounts.register(registration('ReportAuthor'));
  const { cases, graphs } = accounts.requireSession();
  const item = cases.create({ title: 'Report case' });
  const other = cases.create({ title: 'Different case' });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==', 'base64');
  const [image] = graphs.assets.add(item.id, [{ name: 'Background.png', data: png }], true);
  const report = { title: 'Paper report', sheet: { pages: [{
    id: 'first', margin: 42, background: '#f5f3f0', image: image.id, backgroundFit: 'contain',
    objects: [
      { id: 'text', kind: 'text', x: 60, y: 210, width: 450, height: 80, text: 'Find these & details', size: 29, bold: true },
      { id: 'photo', kind: 'image', asset: image.id, x: 450, y: 600, width: 200, height: 160 },
      { id: 'link', kind: 'link', text: 'Read', url: 'https://example.test/document', x: 70, y: 700 },
    ],
  }] } };
  assert.throws(() => graphs.records.save(other.id, 'report', null, report), /Attachment not found/);
  assert.throws(() => graphs.records.save(item.id, 'report', null, { ...report, sheet: { pages: [] } }), /at least one page/);
  const saved = graphs.records.save(item.id, 'report', null, report);
  assert.equal(graphs.records.search('find these', item.id)[0].id, saved.id);
  const output = renderDocument(item.id, saved, graphs);
  assert.match(output.html, /left:60px;top:210px;width:450px;height:80px/);
  assert.match(output.html, /Find these &amp; details/);
  assert.match(output.html, /<a[^>]+href="https:\/\/example\.test\/document"/);
  assert.match(output.html, /class="paper-background"[^>]+data:image\/png/);
  const imported = importCase(graphs, exportCase(graphs, item.id));
  const [restored] = graphs.records.list(imported.id, 'report');
  assert.notEqual(restored.sheet.pages[0].image, image.id);
  assert.equal(restored.sheet.pages[0].image, restored.sheet.pages[0].objects[1].asset);
  assert.deepEqual(graphs.assets.get(imported.id, restored.sheet.pages[0].image).data, png);
  assert.match(renderDocument(item.id, { ...saved, fields: { reportMode: 'blocks' } }, graphs).html, /document-title/);
});

test('writing reports preserve semantic styles, local images and search through case export', async (context) => {
  const accounts = environment(context).reopen();
  await accounts.register(registration('WritingAuthor'));
  const { cases, graphs } = accounts.requireSession();
  const item = cases.create({ title: 'Writing workspace' });
  const foreign = cases.create({ title: 'Separate case' });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==', 'base64');
  const [image] = graphs.assets.add(item.id, [{ name: 'Frame.png', data: png }], true);
  const snap = { type: 'doc', content: [
    { type: 'heading', attrs: { level: 5 }, content: [{ type: 'text', text: 'Раздел <один>' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'Проверка материала', marks: [{ type: 'bold' }] }] },
    { type: 'reportImage', attrs: { asset: image.id, width: 52, alt: 'Проверочный кадр' } },
  ] };
  const report = { title: 'Editable report', fields: { reportMode: 'flow' }, flow: snap };
  assert.throws(() => graphs.records.save(foreign.id, 'report', null, report), /Attachment not found/);
  const saved = graphs.records.save(item.id, 'report', null, report);
  assert.equal(graphs.records.search('материала', item.id)[0].id, saved.id);
  const output = renderDocument(item.id, saved, graphs);
  assert.match(output.html, /<h5><span>Раздел &lt;один&gt;<\/span><\/h5>/);
  assert.match(output.html, /<p><strong>Проверка материала<\/strong><\/p>/);
  assert.match(output.html, /width:52%.*data:image\/png;base64,/);
  assert.match(output.markdown, /##### Раздел <один>/);
  const restored = importCase(graphs, exportCase(graphs, item.id));
  const [copy] = graphs.records.list(restored.id, 'report');
  assert.notEqual(copy.flow.content[2].attrs.asset, image.id);
  assert.deepEqual(graphs.assets.get(restored.id, copy.flow.content[2].attrs.asset).data, png);
  assert.equal(copy.flow.content[0].attrs.level, 5);
});

test('Gemini credentials are profile scoped and only the selected fragment is sent', async (context) => {
  const accounts = environment(context).reopen();
  await accounts.register(registration('Proofreader'));
  const owner = accounts.requireSession();
  const key = 'test-key-only-238571987';
  assert.equal(geminiKey(owner), '');
  assert.equal(saveGeminiKey(owner, key), true);
  assert.equal(Buffer.from(owner.db.prepare("SELECT payload FROM settings WHERE id = 'gemini'").get().payload).includes(key), false);
  const fragment = 'Here is teh selected phrase.';
  const request = context.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(new URL(url).hostname, 'generativelanguage.googleapis.com');
    assert.equal(init.headers['x-goog-api-key'], key);
    assert.equal(init.redirect, 'error');
    assert.deepEqual(JSON.parse(init.body).contents, [{ role: 'user', parts: [{ text: fragment }] }]);
    return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"corrected":"Here is the selected phrase."}' }] } }] });
  });
  await assert.rejects(() => correctText(key, ''), /Select up to/);
  assert.equal(request.mock.callCount(), 0);
  assert.equal(await correctText(geminiKey(owner), fragment), 'Here is the selected phrase.');
  assert.equal(request.mock.callCount(), 1);
  accounts.signOut();
  await accounts.register(registration('OtherProofreader'));
  assert.equal(geminiKey(accounts.requireSession()), '');
});

test('case records, documents and evidence remain scoped and linked through archive and backup restore', async (context) => {
  const accounts = environment(context).reopen();
  await accounts.register(registration('WorkspaceAnalyst'));
  const { cases, graphs } = accounts.requireSession();
  const { records, assets } = graphs;
  const item = cases.create({ title: 'Workspace case', folder: 'Current', favorite: true });
  const other = cases.create({ title: 'Other case' });
  const evidence = Buffer.from('Original evidence');
  const [file] = assets.add(item.id, [{ name: 'Evidence.txt', data: evidence }]);
  assets.organize(item.id, file.id, { folder: 'Incoming', favorite: true });
  assets.renameFolder(item.id, 'Incoming', 'Verified');
  assert.equal(assets.metadata(item.id, file.id).folder, 'Verified');
  assert.equal(cases.renameFolder('Current', 'Active cases')[0].folder, 'Active cases');
  assert.deepEqual(assets.verify(item.id, file.id), { sha256: file.sha256, verified: true });
  const entity = records.save(item.id, 'entity', null, { title: 'Contact', folder: 'People', attributes: [{ name: 'Alias', value: 'Find me' }] });
  const source = records.save(item.id, 'source', null, { title: 'Original register', fields: { url: 'https://example.test/register' }, files: [file.id] });
  const graph = graphs.create(item.id, 'Relationship');
  graphs.organize(item.id, graph.id, { folder: 'Diagrams' });
  graphs.renameFolder(item.id, 'Diagrams', 'Mapped');
  graphs.save(item.id, graph.id, { title: graph.title, revision: 0, snapshot: { ...graph.snapshot, nodes: [
    { id: 'contact', kind: 'entity', label: entity.title, position: { x: 10, y: 15 }, entityId: entity.id, sourceIds: [source.id] },
  ] } });
  assert.throws(() => records.save(other.id, 'hypothesis', null, { title: 'Cross-case link', refs: [{ id: source.id, role: 'support' }] }), /Record not found/);
  assert.throws(() => records.save(item.id, 'entity', '', { title: 'Invalid identifier' }), /Invalid workspace record identifier/);
  const report = records.save(item.id, 'report', null, { title: 'Case report', layout: { numbering: true, footer: 'Local copy' },
    refs: [{ id: source.id, role: 'related' }], blocks: [
      { id: 'notes', kind: 'markdown', text: 'Searchable ++word++\n\n<script>alert(1)</script>' },
      { id: 'citation', kind: 'source', ref: source.id }, { id: 'diagram', kind: 'graph', ref: graph.id },
    ],
  });
  assert.equal(records.search('searchable', item.id)[0].id, report.id);
  assert.equal(records.search('searchable', other.id).length, 0);
  assert.equal(records.search('find me')[0].id, entity.id);
  assert.throws(() => records.save(item.id, 'report', report.id, { ...report, revision: 12 }), /record changed/i);
  const exportResult = renderDocument(item.id, report, graphs);
  assert.match(exportResult.html, /<u>word<\/u>/);
  assert.doesNotMatch(exportResult.html, /<script>/);
  assert.match(exportResult.html, /href="#source-1"/);
  assert.match(exportResult.markdown, /\[Graph\] Relationship/);

  const imported = importCase(graphs, exportCase(graphs, item.id));
  assert.equal(imported.folder, 'Active cases');
  assert.equal(imported.favorite, true);
  const copied = cases.change(item.id, 'duplicate', null, (from, to) => copyCaseResources(graphs, from, to));
  for (const target of [imported, copied]) {
    const [linkedSource] = records.list(target.id, 'source');
    const [linkedEntity] = records.list(target.id, 'entity');
    const [linkedGraph] = graphs.list(target.id);
    const [linkedReport] = records.list(target.id, 'report');
    assert.notEqual(linkedSource.id, source.id);
    assert.deepEqual(assets.get(target.id, linkedSource.files[0]).data, evidence);
    assert.equal(assets.metadata(target.id, linkedSource.files[0]).folder, 'Verified');
    assert.equal(linkedGraph.folder, 'Mapped');
    assert.equal(linkedReport.blocks[2].ref, linkedGraph.id);
    assert.equal(linkedReport.refs[0].id, linkedSource.id);
    assert.deepEqual(graphs.get(target.id, linkedGraph.id).snapshot.nodes[0].sourceIds, [linkedSource.id]);
    assert.equal(graphs.get(target.id, linkedGraph.id).snapshot.nodes[0].entityId, linkedEntity.id);
  }
  assert(cases.activityLog(imported.id).some((event) => event.action === 'recordCreated' && event.title === report.title));

  records.save(null, 'tool', null, { title: 'Local tools', fields: { command: 'example --help' } });
  cases.change(other.id, 'delete');
  const beforeRestore = cases.list().length;
  const backup = await createBackup(graphs, password);
  assert.equal(backup.includes('Original register'), false);
  await assert.rejects(() => restoreBackup(graphs, backup, 'Incorrect test password'), /password is incorrect/);
  assert.equal(cases.list().length, beforeRestore);
  const restored = await restoreBackup(graphs, backup, password);
  assert.equal(restored.cases.length, beforeRestore);
  assert.equal(restored.cases.filter((entry) => entry.deletedAt).length, 1);
  assert.equal(records.list(null, 'tool').length, 2);
});

test('accounts isolate case IDs and persist encrypted records and preferences', async (context) => {
  const env = environment(context);
  let accounts = env.reopen();
  await accounts.register(registration('AnalystA'));
  const body = 'Sensitive investigation notes for the first profile';
  const privateCase = accounts.requireSession().cases.create({ title: 'Private workspace identifier', description: body });
  assert.equal(accounts.profile().preferences.caseView, 'bubbles');
  accounts.preferences({ theme: 'dark', compact: true, caseView: 'list' });
  accounts.preferences({ caseView: 'invalid' });
  assert.equal(accounts.profile().preferences.caseView, 'list');
  accounts.signOut();
  assert.throws(() => accounts.requireSession(), /Sign in/);

  await accounts.register(registration('AnalystB'));
  assert.deepEqual(accounts.requireSession().cases.list(), []);
  assert.throws(() => accounts.requireSession().cases.get(privateCase.id), /not found/);
  assert.throws(() => accounts.requireSession().cases.change(privateCase.id, 'delete'), /not found/);
  assert.equal(accounts.profile().preferences.theme, 'system');
  assert.equal(accounts.profile().preferences.caseView, 'bubbles');
  accounts.signOut();
  await assert.rejects(accounts.signIn({ username: 'AnalystA', password: 'wrong password' }), /Incorrect/);

  accounts = env.reopen();
  await accounts.signIn(credentials('analysta'));
  assert.equal(accounts.requireSession().cases.get(privateCase.id).description, body);
  assert.deepEqual(accounts.profile().preferences, { theme: 'dark', themeVersion: 1, caseView: 'list', compact: true, reducedMotion: false, language:'en' });
  const { db, cases } = accounts.requireSession();
  const legacy = { ...accounts.profile().preferences };
  delete legacy.caseView;
  db.prepare("UPDATE settings SET payload = ? WHERE id = 'appearance'").run(cases.encode('settings:appearance', legacy));
  assert.equal(accounts.profile().preferences.caseView, 'bubbles');
  const vaults = join(env.root, 'profiles');
  for (const file of readdirSync(vaults)) {
    const bytes = readFileSync(join(vaults, file));
    assert.equal(bytes.includes(privateCase.title), false);
    assert.equal(bytes.includes(body), false);
  }
  assert.equal(readFileSync(join(env.root, 'accounts.sqlite')).includes(password), false);
});

test('physics layouts save atomically and preserve case metadata across restarts', async (context) => {
  const env = environment(context);
  let accounts = env.reopen();
  await accounts.register(registration('MapAnalyst'));
  let cases = accounts.requireSession().cases;
  const first = cases.create({ title: 'First case', folder: 'Sources', favorite: true });
  const second = cases.create({ title: 'Second case' });
  assert.throws(() => cases.moveMany([{ id: first.id, x: 40, y: 45 }, { id: 'missing', x: 60, y: 60 }]), /not found/);
  assert.equal(cases.get(first.id).x, first.x);
  assert.throws(() => cases.moveMany([{ id: first.id, x: NaN, y: 50 }]), /Invalid/);
  assert.throws(() => cases.moveMany([{ id: first.id, x: 20, y: 30 }, { id: first.id, x: 40, y: 50 }]), /Invalid/);
  cases.moveMany([{ id: first.id, x: 41.23, y: 52.34 }, { id: second.id, x: 99, y: -1 }]);
  accounts = env.reopen();
  await accounts.signIn(credentials('MapAnalyst'));
  cases = accounts.requireSession().cases;
  assert.deepEqual([cases.get(first.id).x, cases.get(first.id).y], [41.23, 52.34]);
  assert.equal(cases.get(first.id).folder, 'Sources');
  assert.equal(cases.get(first.id).favorite, true);
  assert.deepEqual([cases.get(second.id).x, cases.get(second.id).y], [94, 9]);
  assert.equal(cases.dashboard(first.id).activity.length, 1);
});

test('case positioning, lifecycle and dashboard history survive restart', async (context) => {
  const env = environment(context);
  let accounts = env.reopen();
  await accounts.register(registration('Analyst'));
  let cases = accounts.requireSession().cases;
  const item = cases.create({ title: 'Network review', description: 'Notes' });
  const copy = cases.change(item.id, 'duplicate');
  assert.notEqual(item.id, copy.id);
  assert.equal(copy.description, item.description);
  cases.change(item.id, 'move', { x: 42, y: 51 });
  cases.change(item.id, 'edit', { title: item.title, description: 'Revised notes', status: 'archived' });
  cases.change(item.id, 'open');
  cases.change(item.id, 'delete');
  assert.throws(() => cases.dashboard(item.id), /Restore/);
  accounts = env.reopen();
  await accounts.signIn(credentials('Analyst'));
  cases = accounts.requireSession().cases;
  assert.ok(cases.get(item.id).deletedAt);
  cases.change(item.id, 'restore');
  const dashboard = cases.dashboard(item.id);
  assert.equal(dashboard.item.x, 42);
  assert.equal(dashboard.item.y, 51);
  assert.equal(dashboard.item.status, 'archived');
  assert.ok(dashboard.item.lastOpenedAt);
  assert.deepEqual(dashboard.activity.map(({ action }) => action), ['restored', 'deleted', 'updated', 'created']);
});

test('remembered sessions are revoked on sign-out and password change', async (context) => {
  const env = environment(context);
  let accounts = env.reopen();
  await accounts.register(registration('Analyst'));
  accounts.signOut();
  await accounts.signIn({ ...credentials('Analyst'), remember: true });
  accounts = env.reopen();
  assert.equal((await accounts.resume()).username, 'Analyst');
  accounts.signOut();
  accounts = env.reopen();
  assert.equal(await accounts.resume(), null);
  await accounts.signIn({ ...credentials('Analyst'), remember: true });
  await accounts.changePassword({ currentPassword: password, newPassword: 'A different test password' });
  accounts = env.reopen();
  assert.equal(await accounts.resume(), null);
  await assert.rejects(accounts.signIn(credentials('Analyst')), /Incorrect/);
  await accounts.signIn({ username: 'Analyst', password: 'A different test password' });
  accounts.signOut();
  const vault = join(env.root, 'profiles', readdirSync(join(env.root, 'profiles'))[0]);
  renameSync(vault, `${vault}.moved`);
  await assert.rejects(accounts.signIn({ username: 'Analyst', password: 'A different test password' }), /workspace file is missing/);
});

test('migrates existing case vaults and persists encrypted graphs with case-scoped revisions', async (context) => {
  const env = environment(context);
  let accounts = env.reopen();
  await accounts.register(registration('GraphAnalyst'));
  const initial = accounts.requireSession();
  const item = initial.cases.create({ title: 'Existing case', description: '' });
  accounts.signOut();

  const profiles = join(env.root, 'profiles');
  const vaultPath = join(profiles, readdirSync(profiles)[0]);
  const oldVault = new DatabaseSync(vaultPath);
  oldVault.exec('DROP TABLE workspace_records; DROP TABLE board_assets; DROP TABLE graphs; PRAGMA user_version = 1');
  oldVault.close();
  await accounts.signIn(credentials('GraphAnalyst'));
  const { cases, graphs } = accounts.requireSession();
  const second = cases.create({ title: 'Another case', description: '' });
  assert.equal(cases.get(item.id).title, 'Existing case');
  const graph = graphs.create(item.id, 'Encryption probe graph');
  const snapshot = {
    nodes: [
      { id: 'group', label: 'Group name', kind: 'group', position: { x: 50, y: 60 }, width: 300, height: 160 },
      { id: 'source', label: 'Sensitive source node', kind: 'label', position: { x: 10, y: 50 }, parentId: 'group' },
      { id: 'target', label: 'Destination node', kind: 'entity', position: { x: 600, y: 127 }, entityType: 'Note' },
    ],
    edges: [{ id: 'arrow', source: 'source', target: 'target', label: 'Private connection label', style: 'orthogonal', direction: 'both', dashed: true }],
    viewport: { x: -20, y: 30, zoom: 1.15 },
  };
  const update = { title: 'Renamed private graph', revision: graph.revision, snapshot };
  assert.throws(() => graphs.save(item.id, graph.id, { ...update, snapshot: { ...snapshot, edges: [{ ...snapshot.edges[0], target: 'missing' }] } }), /Invalid graph connection/);
  assert.equal(graphs.save(item.id, graph.id, update).revision, 1);
  assert.throws(() => graphs.save(item.id, graph.id, update), /graph changed/);
  assert.throws(() => graphs.get(second.id, graph.id), /Graph not found/);
  const copy = cases.change(item.id, 'duplicate', null, (source, target) => graphs.copyCase(source, target));
  const copiedGraph = graphs.list(copy.id)[0];
  assert.notEqual(copiedGraph.id, graph.id);
  assert.deepEqual(graphs.get(copy.id, copiedGraph.id).snapshot, graphs.get(item.id, graph.id).snapshot);
  cases.change(item.id, 'delete');
  assert.throws(() => graphs.get(item.id, graph.id), /Restore this investigation/);
  cases.change(item.id, 'restore');
  assert.equal(graphs.list(item.id)[0].nodeCount, 2);

  accounts = env.reopen();
  await accounts.signIn(credentials('GraphAnalyst'));
  const restored = accounts.requireSession().graphs.get(item.id, graph.id);
  assert.deepEqual(restored.snapshot.viewport, snapshot.viewport);
  assert.deepEqual(restored.snapshot.edges, snapshot.edges);
  assert.equal(restored.snapshot.nodes[1].parentId, 'group');
  for (const value of [update.title, snapshot.nodes[1].label, snapshot.edges[0].label]) assert.equal(readFileSync(vaultPath).includes(value), false);
  accounts.signOut();
  await accounts.register(registration('AnotherAnalyst'));
  assert.throws(() => accounts.requireSession().graphs.get(item.id, graph.id), /Investigation not found/);
});

test('round-trips board notes, shapes, ink and snapping with legacy nodes and connections', async (context) => {
  const env = environment(context);
  let accounts = env.reopen();
  await accounts.register(registration('BoardAnalyst'));
  const { cases, graphs } = accounts.requireSession();
  const item = cases.create({ title: 'Notes and links', description: '' });
  const graph = graphs.create(item.id, 'Board');
  const base = { position: { x: 40, y: 80 }, description: '', entityType: '' };
  const nodes = [
    { ...base, id: 'legacy', kind: 'label', label: 'Existing lead' },
    { ...base, id: 'note', kind: 'sticky', label: 'Source review\n' + 'Notes '.repeat(25).trimEnd(), width: 180, height: 160, tone: 'mint' },
    { ...base, id: 'shape', kind: 'shape', label: '', width: 150, height: 100, tone: 'lilac', shape: 'diamond' },
    { ...base, id: 'stroke', kind: 'ink', label: '', width: 50, height: 40, tone: 'clay', points: [{ x: 2, y: 3 }, { x: 24, y: 36 }] },
  ];
  const edge = { id: 'link', source: 'legacy', target: 'shape', label: '', style: 'orthogonal', direction: 'forward', dashed: false };
  const snapshot = { nodes, edges: [edge, { ...edge, id: 'link-note', source: 'shape', target: 'note' }], viewport: { x: 20, y: -40, zoom: .8 }, snap: true };
  assert.throws(() => graphs.save(item.id, graph.id, { title: graph.title, revision: 0, snapshot: { ...snapshot, edges: [{ ...edge, source: 'stroke' }] } }), /Invalid graph connection/);
  graphs.save(item.id, graph.id, { title: graph.title, revision: 0, snapshot });
  accounts = env.reopen();
  await accounts.signIn(credentials('BoardAnalyst'));
  assert.deepEqual(accounts.requireSession().graphs.get(item.id, graph.id).snapshot, snapshot);
});

test('board files survive reopening and case duplication with encrypted case-scoped ownership', async (context) => {
  const env = environment(context);
  let accounts = env.reopen();
  await accounts.register(registration('AttachmentAnalyst'));
  const { cases, graphs } = accounts.requireSession();
  const item = cases.create({ title: 'Attached material', description: '' });
  const another = cases.create({ title: 'Different case', description: '' });
  const graph = graphs.create(item.id, 'Attachments');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==', 'base64');
  const evidence = Buffer.from('Original verification material for this case');
  const [image, file] = graphs.assets.add(item.id, [{ name: 'Local screenshot.png', data: png }, { name: 'Original notes.txt', data: evidence }]);
  assert.equal(image.mime, 'image/png');
  assert.equal(file.mime, 'application/octet-stream');
  assert.throws(() => graphs.assets.get(another.id, image.id), /Attachment not found/);
  const base = { position: { x: 50, y: 50 }, width: 260, height: 110, entityType: '', description: '' };
  const snapshot = { ...graph.snapshot, nodes: [
    { ...base, id: 'image', label: image.name, kind: 'image', assetId: image.id },
    { ...base, id: 'file', label: file.name, kind: 'file', assetId: file.id },
    { ...base, id: 'link', label: 'Source', kind: 'link', url: 'https://example.org/archive' },
  ] };
  assert.throws(() => graphs.save(item.id, graph.id, { revision: 0, title: graph.title, snapshot: { ...snapshot, nodes: [{ ...snapshot.nodes[0], assetId: 'missing' }] } }), /Attachment not found/);
  assert.throws(() => graphs.save(item.id, graph.id, { revision: 0, title: graph.title, snapshot: { ...snapshot, nodes: [{ ...snapshot.nodes[2], url: 'file:///C:/System' }] } }), /HTTP or HTTPS/);
  graphs.save(item.id, graph.id, { revision: 0, title: graph.title, snapshot });
  const clone = cases.change(item.id, 'duplicate', null, (source, target) => graphs.copyCase(source, target));
  const copied = graphs.list(clone.id)[0];
  assert.deepEqual(graphs.assets.get(clone.id, image.id).data, png);

  accounts = env.reopen();
  await accounts.signIn(credentials('AttachmentAnalyst'));
  const restored = accounts.requireSession().graphs;
  assert.deepEqual(restored.get(clone.id, copied.id).snapshot.nodes, snapshot.nodes);
  assert.deepEqual(restored.assets.get(item.id, file.id).data, evidence);
  const profiles = join(env.root, 'profiles');
  const bytes = readFileSync(join(profiles, readdirSync(profiles)[0]));
  assert.equal(bytes.includes(evidence), false);
  assert.equal(bytes.includes(image.name), false);
  accounts.signOut();
  await accounts.register(registration('OtherAttachmentAnalyst'));
  assert.throws(() => accounts.requireSession().graphs.assets.get(item.id, file.id), /Investigation not found/);
});


test('system theme and canvas text defaults survive restarts without leaking between profiles', async (context) => {
  const env = environment(context);
  let accounts = env.reopen();
  await accounts.register(registration('CanvasDefaults'));
  assert.equal(accounts.profile().preferences.theme, 'system');
  accounts.preferences({ theme: 'dark' });
  accounts.preferences({ theme: 'system', canvasTextStyle: { fontFamily: 'Georgia', fontSize: 32, bold: true, align: 'center', lineHeight: 2 } });
  const expected = accounts.profile().preferences.canvasTextStyle;
  assert.throws(() => accounts.preferences({ canvasTextStyle: { fontSize: 1000 } }), /Invalid/);
  assert.throws(() => accounts.preferences({ canvasTextStyle: { fontFamily: '<script>' } }), /Invalid/);
  accounts = env.reopen();
  await accounts.signIn(credentials('CanvasDefaults'));
  assert.equal(accounts.profile().preferences.theme, 'system');
  assert.deepEqual(accounts.profile().preferences.canvasTextStyle, expected);
  accounts.signOut();
  await accounts.register(registration('OtherCanvasDefaults'));
  assert.equal(accounts.profile().preferences.canvasTextStyle, undefined);
});

test('connection defaults persist per account and reject invalid appearance without replacing saved choices', async (context) => {
  const env = environment(context);
  let accounts = env.reopen();
  await accounts.register(registration('ConnectionDefaults'));
  assert.equal(accounts.profile().preferences.canvasConnectionStyle, undefined);
  const expected = { style: 'curved', direction: 'none', dashed: true, strokeWidth: 6 };
  accounts.preferences({ canvasConnectionStyle: { ...expected, label: 'Do not reuse', sourceSide: 'bottom' } });
  assert.deepEqual(accounts.profile().preferences.canvasConnectionStyle, expected);
  accounts.preferences({ compact: true });
  assert.deepEqual(accounts.profile().preferences.canvasConnectionStyle, expected);
  for (const invalid of [null, {}, { ...expected, style: 'invalid' }, { ...expected, direction: 'invalid' }, { ...expected, dashed: 'true' }, { ...expected, strokeWidth: 13 }]) {
    assert.throws(() => accounts.preferences({ canvasConnectionStyle: invalid }), /Invalid/);
    assert.deepEqual(accounts.profile().preferences.canvasConnectionStyle, expected);
  }
  accounts = env.reopen();
  await accounts.signIn(credentials('ConnectionDefaults'));
  assert.deepEqual(accounts.profile().preferences.canvasConnectionStyle, expected);
  accounts.signOut();
  await accounts.register(registration('OtherConnectionDefaults'));
  assert.equal(accounts.profile().preferences.canvasConnectionStyle, undefined);
});

test('legacy appearance starts following the OS once and later manual choices persist', async (context) => {
  const accounts = environment(context).reopen();
  await accounts.register(registration('LegacyAppearance'));
  const { db, cases } = accounts.requireSession();
  db.prepare("UPDATE settings SET payload = ? WHERE id = 'appearance'").run(cases.encode('settings:appearance', { theme: 'light', compact: true }));
  assert.equal(accounts.profile().preferences.theme, 'system');
  assert.equal(accounts.profile().preferences.compact, true);
  accounts.preferences({ theme: 'light' });
  assert.equal(accounts.profile().preferences.theme, 'light');
  accounts.preferences({ compact: false });
  assert.equal(accounts.profile().preferences.theme, 'light');
});
