import assert from 'node:assert/strict';
import test from 'node:test';
import { Position } from '@xyflow/react';
import { normalizeGraphSnapshot } from '../desktop/graphs.mjs';
import { connectionPath, lineMarkers } from '../src/graph/geometry.ts';
import { canvasEdges, connectionAppearance, defaultConnectionWidth, pasteContent, selectedContent } from '../src/graph/model.ts';

const edge = { id: 'line', source: 'a', target: 'b', style: 'curved', direction: 'forward', dashed: false, label: '' };
const snapshot = {
  nodes: ['a', 'b'].map((id, index) => ({ id, kind: 'label', label: id, description: '', entityType: '', position: { x: 200, y: index * 180 } })),
  edges: [edge], viewport: { x: 0, y: 0, zoom: 1 }, snap: false,
};

test('connection widths and disabled arrowheads survive validation, canvas conversion and copying', () => {
  assert.deepEqual(connectionAppearance({ ...edge, label: 'Keep this only here', sourceSide: 'top' }), { style: 'curved', direction: 'forward', dashed: false, strokeWidth: 1.25 });
  assert.equal(defaultConnectionWidth, 1.25);
  assert.equal(normalizeGraphSnapshot(snapshot).edges[0].strokeWidth, undefined);
  for (const strokeWidth of [.5, 1.25, 1.7, 6, 12]) for (const direction of ['none', 'forward', 'reverse', 'both']) {
    const input = { ...snapshot, edges: [{ ...edge, strokeWidth, direction }] };
    const saved = normalizeGraphSnapshot(input);
    assert.deepEqual(saved, input);
    assert.deepEqual(canvasEdges(saved.edges)[0].data, input.edges[0]);
    const copied = pasteContent(selectedContent(saved, new Set(['a', 'b'])), { x: 30, y: 30 });
    assert.equal(copied.edges[0].strokeWidth, strokeWidth);
    assert.equal(copied.edges[0].direction, direction);
  }
  assert.deepEqual(lineMarkers('none', 'arrow'), { markerStart: undefined, markerEnd: undefined });
  for (const strokeWidth of [null, '2', 0, -.5, .49, 12.01, NaN, Infinity, {}]) {
    assert.throws(() => normalizeGraphSnapshot({ ...snapshot, edges: [{ ...edge, strokeWidth }] }), /coordinates or size/);
  }
});

test('legacy arrows keep their right-to-left anchors without a data migration', () => {
  assert.deepEqual(normalizeGraphSnapshot(snapshot), snapshot);
  const [canvas] = canvasEdges([edge]);
  assert.equal(canvas.sourceHandle, 'right');
  assert.equal(canvas.targetHandle, 'left');
  assert.deepEqual(connectionPath('orthogonal', { x: 300, y: 20 }, { x: 500, y: 90 }, 200),
    connectionPath('orthogonal', { x: 300, y: 20 }, { x: 500, y: 90 }, 200, Position.Right, Position.Left));
});

test('all sixteen anchor combinations survive normalization and map to actual handles', () => {
  for (const sourceSide of ['left', 'right', 'top', 'bottom']) for (const targetSide of ['left', 'right', 'top', 'bottom']) {
    const connection = { ...edge, sourceSide, targetSide };
    const saved = normalizeGraphSnapshot({ ...snapshot, edges: [connection] });
    assert.deepEqual(saved.edges, [connection]);
    const [canvas] = canvasEdges(saved.edges, new Set(['line']));
    assert.equal(canvas.sourceHandle, sourceSide);
    assert.equal(canvas.targetHandle, targetSide);
    assert.equal(canvas.reconnectable, true);
  }
  for (const key of ['sourceSide', 'targetSide']) for (const invalid of [null, 'diagonal', '', {}, 1]) {
    assert.throws(() => normalizeGraphSnapshot({ ...snapshot, edges: [{ ...edge, [key]: invalid }] }), /connection side/);
  }
});

test('top and bottom same-side curves bow outside their captions', () => {
  for (const side of [Position.Top, Position.Bottom]) for (const endX of [200, 400, 0]) {
    const [path, x, y] = connectionPath('curved', { x: 200, y: 100 }, { x: endX, y: 100 }, undefined, side, side);
    assert.ok(Number.isFinite(x));
    assert.ok(side === Position.Top ? y < 100 : y > 100);
    assert.doesNotMatch(path, /NaN|Infinity/);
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

test('labels on unequal rounded routes sit halfway along the line, including its bends', () => {
  // The first horizontal leg is longer than half the entire route. The label
  // belongs on that leg, rather than on the outer vertical segment.
  const cornerLength = 12 * (1 + Math.asinh(1) / Math.SQRT2);
  const halfLength = (640 + 180 + 40 - 4 * 12 + 2 * cornerLength) / 2;
  for (const [source, target] of [
    [{ x: 200, y: 0 }, { x: 800, y: 180 }],
    [{ x: 800, y: 180 }, { x: 200, y: 0 }],
  ]) {
    const [, x, y] = connectionPath('orthogonal', source, target, undefined, Position.Right, Position.Right);
    assert.ok(Math.abs(x - (200 + halfLength)) < .05, `label x: ${x}`);
    assert.equal(y, 0);
  }
});

test('straight and zero-length connections keep finite centered labels', () => {
  assert.deepEqual(connectionPath('straight', { x: -100, y: 20 }, { x: 500, y: 180 }).slice(1), [200, 100, 300, 80]);
  for (const style of ['straight', 'curved', 'orthogonal']) {
    const [, x, y] = connectionPath(style, { x: 200, y: 100 }, { x: 200, y: 100 });
    assert.ok(Number.isFinite(x) && Number.isFinite(y));
  }
});
