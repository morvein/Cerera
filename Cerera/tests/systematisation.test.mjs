import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeRecord } from '../desktop/workspace-records.mjs';
import { renderDocument } from '../desktop/workspace-documents.mjs';
import { normalizeSystematisation, templates } from '../desktop/systematisation.mjs';
import { normalizeCustomTemplate, resolveSystematisationTemplate } from '../desktop/systematisation-schema.mjs';

const graphs = { cases: { get: () => ({ title: 'Example investigation' }) } };
function document(template, data) {
  return { ...normalizeRecord('case-1', 'dossier', { title: 'Проверка отчета <test>', fields: { sysTemplate: template, sysData: JSON.stringify(data) } }), kind: 'dossier', updatedAt: '2026-11-29T12:00:00Z', deletedAt: null };
}

test('all six templates normalize, preserve Unicode and export only filled sections', () => {
  assert.equal(templates.length, 6);
  for (const template of templates) {
    const item = document(template.id, { main: { name: 'Тест & пример' } });
    const content = renderDocument('case-1', item, graphs);
    assert.match(content.html, /Тест &amp; пример/);
    assert.match(content.html, /Проверка отчета &lt;test&gt;/);
    assert.match(content.html, /class="report-field-label"/);
    assert.equal((content.html.match(/<h4>/g) ?? []).length, 1);
    assert.equal(content.layout.numbering, false);
  }
});

test('personal contacts keep HLR, SMTP and registrations distinct and escape findings', () => {
  const item = document('personal', { phones: [{ number: '+7 000 000 00 00', hlr: '<script>alert(1)</script>' }], emails: [{ email: 'test@example.test', smtp: 'Recorded result' }], registrations: [{ service: 'Example', identifier: 'test@example.test' }] });
  const content = renderDocument('case-1', item, graphs);
  assert.match(content.html, /Телефоны \/ HLR/);
  assert.match(content.html, /Email \/ SMTP/);
  assert.match(content.html, /Контакты · Регистрации/);
  assert.doesNotMatch(content.html, /<script>/);
  assert.match(content.html, /&lt;script&gt;/);
  assert.match(content.markdown, /test@example.test/);
});

test('company tables preserve people and multiline findings in export', () => {
  const people = Array.from({ length: 80 }, (_, i) => ({ name: `Сотрудник ${i + 1}`, role: 'Director | owner\nVerified' }));
  const item = document('company', { people });
  const content = renderDocument('case-1', item, graphs);
  assert.equal((content.html.match(/<tbody>/g) ?? []).length, 1);
  assert.match(content.html, /Сотрудник 80/);
  assert.match(content.markdown, /Director \\\| owner\s*<br>Verified/);
  assert.match(content.html, /table-header-group/);
});

test('invalid data, excessive rows and oversized fields are rejected before storage', () => {
  assert.throws(() => normalizeSystematisation('missing', '{}'), /valid Systematisation template/);
  for (const raw of ['{', 'null', '[]', '"text"']) assert.throws(() => normalizeSystematisation('personal', raw), /Invalid Systematisation/);
  assert.throws(() => document('personal', { main: { name: 'a'.repeat(4001) } }), /4,000/);
  assert.throws(() => document('company', { people: Array.from({ length: 151 }, () => ({})) }), /150 rows/);
  assert.throws(() => document('company', { people: [null] }), /Invalid report table row/);
  assert.throws(() => document('company', { main: [] }), /Invalid report section/);
});

const custom = () => ({ id: 'custom-vehicle', title: 'Транспорт', description: 'Собственный вид карточки', icon: 'custom', sections: [
  { id: 'details', title: 'Settings', fields: [['vin', 'Full name'], ['notes', 'Примечания', 'textarea'], ['date', 'Дата осмотра', 'date']] },
  { id: 'owners', title: 'Владельцы <test>', columns: [['name', 'Name'], ['source', 'Источник']] },
] });

test('custom card structures retain user labels in both languages and render safely for PDF and transfer', () => {
  const template = custom();
  const fields = { sysTemplate: template.id, sysSchema: JSON.stringify(template), sysData: JSON.stringify({ details: { vin: 'VIN-123', notes: 'Строка 1\nСтрока 2' }, owners: [{ name: '<script>unsafe</script>' }] }) };
  const item = { ...normalizeRecord('case-1', 'dossier', { title: 'Моя карточка', fields }), kind: 'dossier', updatedAt: '2026-12-03T12:00:00Z' };
  assert.deepEqual(resolveSystematisationTemplate(template.id, item.fields.sysSchema), template);
  for (const language of ['en', 'ru']) {
    const result = renderDocument('case-1', item, graphs, {}, true, language);
    assert.match(result.html, />Settings</);
    assert.match(result.html, />Full name</);
    assert.match(result.html, />Name</);
    assert.match(result.html, /Владельцы &lt;test&gt;/);
    assert.match(result.html, /VIN-123/);
    assert.match(result.html, /&lt;script&gt;unsafe&lt;\/script&gt;/);
    assert.doesNotMatch(result.html, /<script>/);
    assert.doesNotMatch(result.html, />Источник</); // Empty columns remain omitted.
  }
});

test('custom schemas reject malformed structures, duplicate keys, reserved names and built-in replacement', () => {
  const invalid = mutate => { const template = custom(); mutate(template); assert.throws(() => normalizeCustomTemplate(template)); };
  for (const raw of ['null', '[]', '{}', '{']) assert.throws(() => normalizeCustomTemplate(raw), /Invalid custom/);
  invalid(value => { value.id = 'personal'; });
  invalid(value => { value.title = ' '; });
  invalid(value => { value.title = 'a'.repeat(101); });
  invalid(value => { value.sections = []; });
  invalid(value => { value.sections.push(value.sections[0]); });
  invalid(value => { value.sections[0].fields.push(['vin', 'Повтор']); });
  invalid(value => { value.sections[0].fields[0][0] = '__proto__'; });
  invalid(value => { value.sections[0].fields[0][2] = 'javascript'; });
  invalid(value => { value.sections[0].columns = [['column', 'Столбец']]; });
  invalid(value => { value.sections = Array.from({ length: 31 }, (_, i) => ({ id: `s${i}`, title: 'Раздел', fields: [['f', 'Поле']] })); });
  invalid(value => { value.sections[0].fields = Array.from({ length: 31 }, (_, i) => [`f${i}`, 'Поле']); });
  invalid(value => { value.sections = Array.from({ length: 11 }, (_, i) => ({ id: `s${i}`, title: 'Раздел', fields: Array.from({ length: 30 }, (_, j) => [`f${j}`, 'Поле']) })); });
  const schema = JSON.stringify(custom());
  assert.throws(() => normalizeSystematisation('custom-other', '{}', schema), /does not match/);
  assert.throws(() => normalizeSystematisation('personal', '{}', schema), /cannot be replaced/);
  assert.throws(() => normalizeSystematisation('custom-vehicle', JSON.stringify({ owners: [{}].fill(null) }), schema), /Invalid report table row/);
  assert.throws(() => normalizeSystematisation('custom-vehicle', JSON.stringify({ owners: Array.from({ length: 151 }, () => ({})) }), schema), /150 rows/);
});
