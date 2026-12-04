import assert from 'node:assert/strict';
import test from 'node:test';
import { stepCasePhysics } from '../src/casePhysics.ts';

const body = (id, x, y, folder = '') => ({ id, x, y, homeX: x, homeY: y, vx: 0, vy: 0, folder });
const forces = { repulsion: 50, gravity: 20, grouping: false, radius: 5 };

test('dragging a pinned case pushes its neighbours without moving the dragged case', () => {
  const nodes = [body('dragged', 50, 50), body('neighbour', 51, 50)];
  for (let i = 0; i < 60; i++) stepCasePhysics(nodes, 1000, 600, forces, 'dragged');
  assert.equal(nodes[0].x, 50);
  assert.equal(nodes[0].y, 50);
  assert.ok(nodes[1].x > 54, `neighbour did not move: ${nodes[1].x}`);
});

test('coincident nodes separate deterministically and settle within the map boundaries', () => {
  const nodes = Array.from({ length: 20 }, (_, i) => body(String(i), 50, 50));
  const same = structuredClone(nodes);
  for (let i = 0; i < 420; i++) {
    stepCasePhysics(nodes, 1000, 600, forces, null);
    stepCasePhysics(same, 1000, 600, forces, null);
  }
  assert.deepEqual(nodes, same);
  assert.ok(Math.hypot(nodes[0].x - nodes[1].x, nodes[0].y - nodes[1].y) > 1);
  for (const node of nodes) {
    assert.ok(Number.isFinite(node.x) && Number.isFinite(node.y) && Number.isFinite(node.vx));
    assert.ok(node.x >= 6 && node.x <= 94 && node.y >= 9 && node.y <= 91);
  }
});

test('optional folder clustering brings a group closer than independent repulsion', () => {
  const separate = [body('one', 20, 50, 'Sources'), body('two', 80, 50, 'Sources')];
  const grouped = structuredClone(separate);
  for (let i = 0; i < 240; i++) {
    stepCasePhysics(separate, 1000, 600, forces, null);
    stepCasePhysics(grouped, 1000, 600, { ...forces, grouping: true }, null);
  }
  assert.ok(grouped[1].x - grouped[0].x < separate[1].x - separate[0].x);
});
