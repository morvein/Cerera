import assert from 'node:assert/strict';
import test from 'node:test';
import { Position } from '@xyflow/react';
import { normalizeGraphSnapshot } from '../desktop/graphs.mjs';
import { connectionPath } from '../src/graph/geometry.ts';
import { canvasEdges } from '../src/graph/model.ts';

const edge = { id: 'line', source: 'a', target: 'b', style: 'curved', direction: 'forward', dashed: false, label: '' };
const snapshot = {
  nodes: ['a', 'b'].map((id, index) => ({ id, kind: 'label', label: id, description: '', entityType: '', position: { x: 200, y: index * 180 } })),
  edges: [edge], viewport: { x: 0, y: 0, zoom: 1 }, snap: false,
};

test('legacy arrows keep their right-to-left anchors without a data migration', () => {
  assert.deepEqual(normalizeGraphSnapshot(snapshot), snapshot);
  const [canvas] = canvasEdges([edge]);
  assert.equal(canvas.sourceHandle, 'right');
  assert.equal(canvas.targetHandle, 'left');
  assert.deepEqual(connectionPath('orthogonal', { x: 300, y: 20 }, { x: 500, y: 90 }, 200),
    connectionPath('orthogonal', { x: 300, y: 20 }, { x: 500, y: 90 }, 200, Position.Right, Position.Left));
});

test('all four anchor combinations survive normalization and map to actual handles', () => {
  for (const sourceSide of ['left', 'right']) for (const targetSide of ['left', 'right']) {
    const connection = { ...edge, sourceSide, targetSide };
    const saved = normalizeGraphSnapshot({ ...snapshot, edges: [connection] });
    assert.deepEqual(saved.edges, [connection]);
    const [canvas] = canvasEdges(saved.edges, new Set(['line']));
    assert.equal(canvas.sourceHandle, sourceSide);
    assert.equal(canvas.targetHandle, targetSide);
    assert.equal(canvas.reconnectable, true);
  }
  for (const key of ['sourceSide', 'targetSide']) for (const invalid of [null, 'top', '', {}, 1]) {
    assert.throws(() => normalizeGraphSnapshot({ ...snapshot, edges: [{ ...edge, [key]: invalid }] }), /connection side/);
  }
});

test('same-column curves bow outside the chosen side and retain the arrow endpoints', () => {
  for (const side of [Position.Left, Position.Right]) for (const [startY, endY] of [[0, 180], [180, 0], [0, 0]]) {
    const [path, labelX, labelY] = connectionPath('curved', { x: 200, y: startY }, { x: 200, y: endY }, 200, side, side);
    assert.ok(side === Position.Left ? labelX < 200 : labelX > 200);
    assert.ok(Number.isFinite(labelY));
    assert.ok(path.startsWith(`M200,${startY} C`));
    assert.ok(path.endsWith(`200,${endY}`));
    assert.doesNotMatch(path, /NaN|Infinity/);
  }
});

test('rounded same-side arrows route outside texts and opposite-side arrows follow their anchors', () => {
  const [left] = connectionPath('orthogonal', { x: 200, y: 0 }, { x: 200, y: 180 }, 200, Position.Left, Position.Left);
  const [right] = connectionPath('orthogonal', { x: 200, y: 0 }, { x: 200, y: 180 }, 200, Position.Right, Position.Right);
  assert.match(left, /160/);
  assert.match(right, /240/);
  const [reverse] = connectionPath('curved', { x: 200, y: 0 }, { x: 100, y: 180 }, 200, Position.Left, Position.Right);
  assert.match(reverse, /^M200,0 C150,0 150,180 100,180$/);
});
