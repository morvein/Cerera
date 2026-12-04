type Point = { x: number; y: number };
type AlignmentNode = {
  id: string; parentId?: string; position: Point; width?: number; height?: number;
  measured?: { width?: number; height?: number }; hidden?: boolean;
};
type Bounds = { x: number; y: number; width: number; height: number };
export type AlignmentGuide = { axis: 'x' | 'y'; at: number; from: number; to: number };
type Match = { delta: number; at: number; target: Bounds; priority: number };

/** Snap a dragged selection as one unit, using absolute canvas coordinates. */
export function alignDraggedNodes<T extends AlignmentNode>(nodes: T[], moving: Set<string>, tolerance: number) {
  const byId = new Map(nodes.map(node => [node.id, node]));
  function ancestors(node: AlignmentNode) {
    const ids = new Set<string>();
    let parentId = node.parentId;
    while (parentId && !ids.has(parentId)) {
      ids.add(parentId);
      parentId = byId.get(parentId)?.parentId;
    }
    return ids;
  }
  function bounds(node: AlignmentNode): Bounds {
    const point = { ...node.position };
    for (const id of ancestors(node)) {
      const parent = byId.get(id);
      if (parent) { point.x += parent.position.x; point.y += parent.position.y; }
    }
    return { ...point, width: node.measured?.width ?? node.width ?? 0, height: node.measured?.height ?? node.height ?? 0 };
  }
  const roots = nodes.filter(node => moving.has(node.id) && ![...ancestors(node)].some(id => moving.has(id)));
  const empty = { nodes, guides: [] as AlignmentGuide[] };
  if (!roots.length) return empty;
  const boxes = roots.map(bounds);
  const left = Math.min(...boxes.map(box => box.x));
  const top = Math.min(...boxes.map(box => box.y));
  const group = { x: left, y: top, width: Math.max(...boxes.map(box => box.x + box.width)) - left, height: Math.max(...boxes.map(box => box.y + box.height)) - top };
  const parents = new Set(roots.flatMap(node => [...ancestors(node)]));
  const candidates = nodes.filter(node => !node.hidden && !moving.has(node.id) && !parents.has(node.id)
    && ![...ancestors(node)].some(id => moving.has(id))).map(bounds);
  function nearest(axis: 'x' | 'y'): Match | undefined {
    const size = axis === 'x' ? 'width' : 'height';
    let best: Match | undefined;
    for (const target of candidates) {
      for (const ownAnchor of [0, .5, 1]) for (const targetAnchor of [0, .5, 1]) {
        const at = target[axis] + target[size] * targetAnchor;
        const delta = at - (group[axis] + group[size] * ownAnchor);
        const priority = ownAnchor === targetAnchor ? 0 : 1;
        if (Math.abs(delta) <= tolerance && (!best || Math.abs(delta) < Math.abs(best.delta)
          || (Math.abs(delta) === Math.abs(best.delta) && priority < best.priority))) best = { delta, at, target, priority };
      }
    }
    return best;
  }
  const x = nearest('x');
  const y = nearest('y');
  if (!x && !y) return empty;
  const dx = x?.delta ?? 0;
  const dy = y?.delta ?? 0;
  const rootIds = new Set(roots.map(node => node.id));
  const adjusted = nodes.map(node => rootIds.has(node.id) ? { ...node, position: { x: node.position.x + dx, y: node.position.y + dy } } : node);
  const guides: AlignmentGuide[] = [];
  const margin = tolerance * 3;
  if (x) guides.push({ axis: 'x', at: x.at, from: Math.min(group.y + dy, x.target.y) - margin, to: Math.max(group.y + dy + group.height, x.target.y + x.target.height) + margin });
  if (y) guides.push({ axis: 'y', at: y.at, from: Math.min(group.x + dx, y.target.x) - margin, to: Math.max(group.x + dx + group.width, y.target.x + y.target.width) + margin });
  return { nodes: adjusted, guides };
}
