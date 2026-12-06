import assert from 'node:assert/strict';
import test from 'node:test';
import { processDiagram, processSteps } from '../src/graph/processDiagram.ts';
import { connectionAnchor, connectionPath, sidePosition } from '../src/graph/geometry.ts';
import { normalizeGraphSnapshot } from '../desktop/graphs.mjs';

const measure = text => Array.from(text).length * 10;
const steps = ['Начало плана', 'Вступление в контакт', 'Длинная подпись этапа с несколькими словами', 'Предложение', 'Обратные контакты', 'Фиксация данных', 'Анализ результатов', 'Обработка данных', 'Завершение'];

test('reference layout aligns both rows by their centres and reverses the lower arrows', () => {
  const graph = processDiagram(steps, 'loop', measure);
  const centre = node => node.position.y + node.height / 2;
  assert.equal(centre(graph.nodes[1]), centre(graph.nodes[2]));
  assert.equal(centre(graph.nodes[2]), centre(graph.nodes[3]));
  assert.equal(centre(graph.nodes[5]), centre(graph.nodes[6]));
  assert.equal(centre(graph.nodes[6]), centre(graph.nodes[7]));
  assert.equal(graph.edges[0].sourceSide, 'top');
  assert.equal(graph.edges[3].targetSide, 'top');
  assert.equal(graph.edges[4].sourceSide, 'bottom');
  assert.equal(graph.edges[5].sourceSide, 'left');
  assert.equal(graph.edges[7].targetSide, 'bottom');
});

test('all supported sizes have readable nonoverlapping captions and finite routes outside other captions', () => {
  for (const layout of ['loop', 'horizontal', 'vertical']) for (let count = 2; count <= 24; count++) {
    const graph = processDiagram(Array.from({ length: count }, (_, i) => i % 3 ? steps[i % steps.length] : 'Ш'.repeat(240)), layout, measure);
    assert.equal(graph.nodes.length, count);
    assert.equal(graph.edges.length, count - 1);
    const boxes = graph.nodes.map(node => ({ x: node.position.x, y: node.position.y, width: node.width, height: node.height }));
    boxes.forEach((a, i) => boxes.slice(i + 1).forEach(b => {
      assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y, `${layout} ${count}: overlapping captions`);
    }));
    graph.edges.forEach((edge, i) => {
      const a = connectionAnchor(boxes[i], edge.sourceSide), b = connectionAnchor(boxes[i + 1], edge.targetSide);
      const [path] = connectionPath(edge.style, a, b, boxes[i].x, sidePosition[edge.sourceSide], sidePosition[edge.targetSide]);
      assert.doesNotMatch(path, /NaN|Infinity/);
      const values = path.match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi).map(Number);
      assert.deepEqual(values.slice(0, 2), [a.x, a.y]);
      assert.deepEqual(values.slice(-2), [b.x, b.y]);
      if (path.includes('C')) for (let sample = 1; sample < 100; sample++) {
        const t = sample / 100, u = 1 - t;
        const x = u ** 3 * values[0] + 3 * u * u * t * values[2] + 3 * u * t * t * values[4] + t ** 3 * values[6];
        const y = u ** 3 * values[1] + 3 * u * u * t * values[3] + 3 * u * t * t * values[5] + t ** 3 * values[7];
        boxes.forEach(box => assert.ok(!(x > box.x + .1 && x < box.x + box.width - .1 && y > box.y + .1 && y < box.y + box.height - .1), `${layout} ${count}: line ${i} crosses a caption`));
      }
    });
  }
});

test('captions, all connection sides and grid survive storage validation', () => {
  const graph = processDiagram(steps, 'loop', measure);
  for (const grid of ['lines', 'dots', 'none']) {
    const snapshot = { ...graph, viewport: { x: 0, y: 0, zoom: 1 }, snap: false, grid };
    assert.deepEqual(normalizeGraphSnapshot(snapshot), snapshot);
  }
  assert.throws(() => normalizeGraphSnapshot({ ...graph, viewport: { x: 0, y: 0, zoom: 1 }, grid: 'invalid' }), /grid pattern/);
});

test('step input skips empty lines and rejects invalid counts and overly long captions', () => {
  assert.deepEqual(processSteps('  Начало \r\n\r\n Конец '), ['Начало', 'Конец']);
  for (const invalid of [[], ['one'], Array(25).fill('step'), ['a', 'a'.repeat(241)], ['a', '  ']]) {
    assert.throws(() => processDiagram(invalid, 'loop', measure), /2–24 steps/);
  }
});

test('new process diagrams reuse connection appearance without overriding their routing anchors', () => {
  const appearance = { style: 'orthogonal', direction: 'none', strokeWidth: 6, dashed: true };
  const baseline = processDiagram(steps, 'loop', measure);
  const custom = processDiagram(steps, 'loop', measure, appearance);
  custom.edges.forEach((edge, index) => {
    for (const [key, value] of Object.entries(appearance)) assert.equal(edge[key], value);
    assert.equal(edge.sourceSide, baseline.edges[index].sourceSide);
    assert.equal(edge.targetSide, baseline.edges[index].targetSide);
    assert.equal(edge.label, '');
  });
});
