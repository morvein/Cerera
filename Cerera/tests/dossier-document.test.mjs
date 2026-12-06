import assert from 'node:assert/strict';
import { test } from 'node:test';
import { markdownFlow } from '../desktop/dossier-document.mjs';
import { normalizeFlow } from '../desktop/report-flow.mjs';

test('dossier Markdown becomes editable tables, lists, quotes, code and safe formatted links', () => {
  const nodes = markdownFlow('# Раздел\n\n**Жирный** _курсив_ ++подчёркнутый++ ~~зачёркнутый~~ `код` [Реестр](https://example.test)\nстрока\n\n| Имя | Роль |\n| --- | --- |\n| Иван | **Директор** |\n\n3. Первый\n4. Второй\n   - Вложенный\n\n> Цитата\n\n```js\nconst x = 1;\n```\n\n---\n\n<script>alert(1)</script> [опасно](javascript:alert(1))');
  const flow = normalizeFlow({ type: 'doc', content: nodes }, id => id);
  const types = flow.content.map(node => node.type);
  for (const type of ['heading', 'paragraph', 'table', 'orderedList', 'blockquote', 'codeBlock', 'horizontalRule']) assert.ok(types.includes(type));
  assert.equal(flow.content.find(node => node.type === 'orderedList').attrs.start, 3);
  const table = flow.content.find(node => node.type === 'table');
  assert.equal(table.content[0].content[0].type, 'tableHeader');
  assert.equal(table.content[1].content[1].content[0].content[0].marks[0].type, 'bold');
  const marks = flow.content[1].content.flatMap(node => node.marks ?? []);
  for (const type of ['bold', 'italic', 'underline', 'strike', 'code', 'link']) assert.ok(marks.some(mark => mark.type === type));
  assert.equal(marks.find(mark => mark.type === 'link').attrs.href, 'https://example.test/');
  assert.ok(!JSON.stringify(flow.content.at(-1)).includes('"type":"link"'));
});
