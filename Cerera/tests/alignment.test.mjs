import assert from 'node:assert/strict';
import test from 'node:test';
import { alignDraggedNodes } from '../src/graph/alignment.ts';

const node = (id, x, y, extra = {}) => ({ id, position: { x, y }, width: 100, height: 40, ...extra });

test('aligns both axes to separate neighbours without mutating the input', () => {
  const nodes = [node('row', 100, 100), node('column', 400, 400), node('drag', 397, 104)];
  const result = alignDraggedNodes(nodes, new Set(['drag']), 6);
  assert.deepEqual(result.nodes[2].position, { x: 400, y: 100 });
  assert.deepEqual(nodes[2].position, { x: 397, y: 104 });
  assert.equal(result.guides.find(guide => guide.axis === 'x').at, 400);
  assert.equal(result.guides.find(guide => guide.axis === 'y').at, 100);
});

test('aligns unequal widths by their centres and respects the zoom-adjusted tolerance', () => {
  const nodes = [node('target', 100, 100, { width: 200 }), node('drag', 153, 300)];
  assert.equal(alignDraggedNodes(nodes, new Set(['drag']), 6).nodes[1].position.x, 150);
  assert.equal(alignDraggedNodes(nodes, new Set(['drag']), 6 / 3).nodes[1].position.x, 153);
});

test('translates a selection together while preserving distances between its objects', () => {
  const nodes = [node('target', 400, 100), node('one', 397, 300), node('two', 597, 350)];
  const result = alignDraggedNodes(nodes, new Set(['one', 'two']), 6);
  assert.equal(result.nodes[1].position.x, 400);
  assert.equal(result.nodes[2].position.x, 600);
  assert.equal(result.nodes[2].position.y - result.nodes[1].position.y, 50);
});

test('uses absolute coordinates for children and ignores their own frame', () => {
  const nodes = [node('frame', 300, 200, { width: 400, height: 400 }), node('target', 450, 100), node('child', 147, 120, { parentId: 'frame' })];
  const result = alignDraggedNodes(nodes, new Set(['child']), 6);
  assert.equal(result.nodes[2].position.x, 150);
  assert.equal(result.guides.find(guide => guide.axis === 'x').at, 450);
  assert.deepEqual(alignDraggedNodes(nodes.slice(0, 1).concat(nodes[2]), new Set(['child']), 6).guides, []);
});

test('moves a frame once and excludes its descendants as alignment targets', () => {
  const nodes = [node('target', 400, 100), node('frame', 397, 300), node('child', 0, 0, { parentId: 'frame' })];
  const result = alignDraggedNodes(nodes, new Set(['frame', 'child']), 6);
  assert.equal(result.nodes[1].position.x, 400);
  assert.deepEqual(result.nodes[2].position, { x: 0, y: 0 });
  assert.deepEqual(alignDraggedNodes(nodes.slice(1), new Set(['frame']), 6).guides, []);
});
