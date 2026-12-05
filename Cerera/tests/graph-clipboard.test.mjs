import assert from 'node:assert/strict';
import test from 'node:test';
import { pasteContent, pasteContentAt, selectedContent } from '../src/graph/model.ts';

const node = (id, x, y, extra = {}) => ({
  id, kind: 'entity', position: { x, y }, label: id, description: '', entityType: '', ...extra,
});
const edge = (source, target) => ({ id: 'connection', source, target, style: 'straight', direction: 'forward', dashed: false, label: 'Connected' });

test('pastes at the target point, preserving spacing and reconnecting copied nodes', () => {
  const fragment = { nodes: [node('a', 900, -300), node('b', 1100, -400)], edges: [edge('a', 'b')] };
  const before = structuredClone(fragment);
  const pasted = pasteContentAt(fragment, { x: -500, y: 700 });
  assert.deepEqual(pasted.nodes.map(item => item.position), [{ x: -500, y: 800 }, { x: -300, y: 700 }]);
  assert.notEqual(pasted.nodes[0].id, 'a');
  assert.notEqual(pasted.nodes[1].id, 'b');
  assert.notEqual(pasted.edges[0].id, 'connection');
  assert.equal(pasted.edges[0].source, pasted.nodes[0].id);
  assert.equal(pasted.edges[0].target, pasted.nodes[1].id);
  assert.deepEqual(fragment, before);

  const next = pasteContentAt(fragment, { x: 2400, y: 1600 });
  assert.deepEqual(next.nodes.map(item => item.position), [{ x: 2400, y: 1700 }, { x: 2600, y: 1600 }]);
  assert.notEqual(next.nodes[0].id, pasted.nodes[0].id);
});

test('moves the copied group once and preserves child coordinates and connections', () => {
  const content = { nodes: [node('group', 1000, 800, { kind: 'group' }),
    node('a', 20, 40, { parentId: 'group' }), node('b', 220, 90, { parentId: 'group' })], edges: [edge('a', 'b')] };
  const pasted = pasteContentAt(selectedContent(content, new Set(['group'])), { x: 100, y: 200 });
  assert.deepEqual(pasted.nodes.map(item => item.position), [{ x: 100, y: 200 }, { x: 20, y: 40 }, { x: 220, y: 90 }]);
  assert.equal(pasted.nodes[1].parentId, pasted.nodes[0].id);
  assert.equal(pasted.nodes[2].parentId, pasted.nodes[0].id);
  assert.equal(pasted.edges[0].source, pasted.nodes[1].id);
  assert.equal(pasted.edges[0].target, pasted.nodes[2].id);
});

test('pastes selected children outside their original group at the target point', () => {
  const content = { nodes: [node('group', 1000, 800, { kind: 'group' }),
    node('a', 20, 40, { parentId: 'group' }), node('b', 220, 90, { parentId: 'group' })], edges: [edge('a', 'b')] };
  const pasted = pasteContentAt(selectedContent(content, new Set(['a', 'b'])), { x: -200, y: 300 });
  assert.deepEqual(pasted.nodes.map(item => item.position), [{ x: -200, y: 300 }, { x: 0, y: 350 }]);
  assert.ok(pasted.nodes.every(item => !item.parentId));
});

test('handles an empty selection and keeps duplication relative to the original', () => {
  assert.deepEqual(pasteContentAt({ nodes: [], edges: [] }, { x: 100, y: 200 }), { nodes: [], edges: [] });
  const duplicated = pasteContent({ nodes: [node('a', 1000, 800)], edges: [] }, { x: 30, y: 30 });
  assert.deepEqual(duplicated.nodes[0].position, { x: 1030, y: 830 });
});
