import type { CSSProperties } from 'react';
import configuration from '../../desktop/board-text.json';
import type { BoardTextStyle, GraphNode } from './model';
import { normalizeTextRanges } from '../../desktop/board-text-ranges.mjs';
import type { TextColorRange } from './model';

export const textFonts = configuration.fonts;
export const defaultTextStyle = configuration.defaults as BoardTextStyle;
export const textStyle = (node: GraphNode): BoardTextStyle => ({ ...defaultTextStyle, ...node.textStyle });
export function textCss(node: GraphNode): CSSProperties {
  const style = textStyle(node);
  return { fontFamily: `"${style.fontFamily}", ${['Georgia', 'Times New Roman'].includes(style.fontFamily) ? 'serif' : ['Courier New', 'Consolas'].includes(style.fontFamily) ? 'monospace' : 'sans-serif'}`,
    fontSize: style.fontSize, fontWeight: style.bold ? 700 : 400, fontStyle: style.italic ? 'italic' : 'normal', textDecoration: style.underline ? 'underline' : 'none',
    textAlign: style.align, lineHeight: style.lineHeight, color: style.color === 'auto' ? 'var(--text)' : style.color };
}

export function toggleTextList(label: string, type: 'bullet' | 'number') {
  const lines = label.split('\n');
  const pattern = type === 'bullet' ? /^• / : /^\d+\. /;
  const removing = lines.every(line => pattern.test(line));
  return lines.map((line, index) => {
    const text = line.replace(/^(?:• |\d+\. )/, '');
    return removing ? text : `${type === 'bullet' ? '• ' : `${index + 1}. `}${text}`;
  }).join('\n');
}

export function textListChange(node: GraphNode, type: 'bullet' | 'number'): Pick<GraphNode, 'label' | 'textRanges'> {
  const label = toggleTextList(node.label, type);
  if (!node.textRanges?.length) return { label };
  const former = node.label.split('\n'), next = label.split('\n');
  const ranges: TextColorRange[] = [];
  let oldOffset = 0, newOffset = 0;
  former.forEach((line, index) => {
    const oldPrefix = /^(?:• |\d+\. )/.exec(line)?.[0].length ?? 0;
    const newPrefix = /^(?:• |\d+\. )/.exec(next[index])?.[0].length ?? 0;
    for (const range of node.textRanges!) {
      const from = Math.max(range.from, oldOffset + oldPrefix), to = Math.min(range.to, oldOffset + line.length);
      if (from < to) ranges.push({ ...range, from: newOffset + newPrefix + from - oldOffset - oldPrefix, to: newOffset + newPrefix + to - oldOffset - oldPrefix });
    }
    oldOffset += line.length + 1; newOffset += next[index].length + 1;
  });
  return { label, textRanges: normalizeTextRanges(ranges, label) };
}
