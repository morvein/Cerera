import type { BoardTextStyle, ConnectionAppearance, ConnectionSide, GraphContent, GraphNode } from './model';

export type ProcessLayout = 'loop' | 'horizontal' | 'vertical';
export const processTextStyle: BoardTextStyle = {
  fontFamily: 'Segoe UI', fontSize: 18, bold: false, italic: false, underline: false,
  align: 'left', lineHeight: 1.4, color: 'auto', highlight: 'none',
};

export function processSteps(value: string) {
  return value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
}

// Measure before placement: all row centres and connection ports remain aligned,
// even when one caption wraps onto several lines.
export function processDiagram(steps: string[], layout: ProcessLayout, measure: (text: string) => number, connectionStyle?: ConnectionAppearance): GraphContent {
  if (steps.length < 2 || steps.length > 24 || steps.some(step => !step.trim() || step.length > 240)) {
    throw new Error('Enter 2–24 steps, up to 240 characters per step.');
  }
  const nodes: GraphNode[] = steps.map((step, index) => {
    const lines: string[] = [];
    let line = '';
    for (const word of step.trim().split(/\s+/)) {
      if (line && measure(`${line} ${word}`) > 252) { lines.push(line); line = ''; }
      for (const character of Array.from(word)) {
        if (line && measure(line + character) > 252) { lines.push(line); line = ''; }
        line += character;
      }
      line += ' ';
    }
    if (line.trim()) lines.push(line.trimEnd());
    const label = lines.map(value => value.trimEnd()).join('\n');
    return { id: `step-${index}`, kind: 'label', label, description: '', entityType: '', position: { x: 0, y: 0 },
      width: Math.max(96, ...lines.map(value => Math.ceil(measure(value.trimEnd())) + 8)),
      height: Math.max(30, Math.ceil(lines.length * processTextStyle.fontSize * processTextStyle.lineHeight) + 6),
      textStyle: { ...processTextStyle } };
  });
  const maxWidth = Math.max(...nodes.map(node => node.width!));
  const maxHeight = Math.max(...nodes.map(node => node.height!));
  const pitch = maxWidth + 100;
  const rowGap = Math.max(320, maxHeight * 3 + 100);
  const sides: [ConnectionSide, ConnectionSide][] = [];
  const place = (index: number, x: number, y: number) => {
    const node = nodes[index];
    node.position = { x: x - node.width! / 2, y: y - node.height! / 2 };
  };
  if (layout !== 'loop' || nodes.length < 5) {
    nodes.forEach((_, index) => {
      place(index, layout === 'vertical' ? 0 : index * pitch, layout === 'vertical' ? index * (maxHeight + 90) : 0);
      if (index) sides.push(layout === 'vertical' ? ['bottom', 'top'] : ['right', 'left']);
    });
  } else {
    const topCount = Math.ceil((nodes.length - 3) / 2);
    const bottomCount = nodes.length - 3 - topCount;
    place(0, 0, rowGap * .42);
    for (let index = 0; index < topCount; index++) {
      place(index + 1, (index + 1) * pitch, 0);
      sides.push(index === 0 ? ['top', 'left'] : ['right', 'left']);
    }
    const turn = topCount + 1;
    place(turn, (topCount + 1) * pitch, rowGap / 2);
    sides.push(['right', 'top']);
    for (let index = 0; index < bottomCount; index++) {
      place(turn + index + 1, (topCount - index) * pitch, rowGap);
      sides.push(index === 0 ? ['bottom', 'right'] : ['left', 'right']);
    }
    place(nodes.length - 1, 0, rowGap * .78);
    sides.push(bottomCount ? ['left', 'bottom'] : ['bottom', 'bottom']);
  }
  return { nodes, edges: sides.map(([sourceSide, targetSide], index) => ({
    id: `line-${index}`, source: nodes[index].id, target: nodes[index + 1].id,
    style: 'curved', direction: 'forward', dashed: false, ...connectionStyle, label: '', sourceSide, targetSide,
  })) };
}
