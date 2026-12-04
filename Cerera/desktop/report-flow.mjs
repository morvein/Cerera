import { InputError } from './investigations.mjs';
import { boardUrl } from './board-assets.mjs';

const blocks = ['paragraph', 'heading', 'bulletList', 'orderedList', 'blockquote', 'codeBlock', 'horizontalRule', 'reportImage', 'pageBreak', 'table'];
const children = {
  doc: blocks, blockquote: blocks, bulletList: ['listItem'], orderedList: ['listItem'], listItem: blocks,
  paragraph: ['text', 'hardBreak'], heading: ['text', 'hardBreak'], codeBlock: ['text'],
  table:['tableRow'], tableRow:['tableCell','tableHeader'], tableCell:['paragraph','bulletList','orderedList'], tableHeader:['paragraph'],
};
const marks = new Set(['bold', 'italic', 'underline', 'strike', 'code', 'link', 'fieldLabel']);
const integer = (value, min, max, fallback) => Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;

export function normalizeFlow(input, recordId) {
  if (input === undefined) return undefined;
  if (input?.type !== 'doc') throw new InputError('This report has an invalid writing document.');
  let count = 0, total = 0;
  function visit(node, depth) {
    if (!node || typeof node !== 'object' || ++count > 25000 || depth > 18) throw new InputError('This writing document exceeds the supported limits.');
    const { type } = node;
    if (type === 'text') {
      if (typeof node.text !== 'string' || !node.text || (total += node.text.length) > 750000) throw new InputError('This writing document has invalid or excessively long text.');
      if (node.marks !== undefined && (!Array.isArray(node.marks) || node.marks.length > 7)) throw new InputError('This text has invalid formatting.');
      const seen = new Set();
      const cleaned = (node.marks ?? []).flatMap((mark) => {
        if (!marks.has(mark?.type) || seen.has(mark.type)) return [];
        seen.add(mark.type);
        if (mark.type === 'link') return [{ type: 'link', attrs: { href: boardUrl(mark.attrs?.href) } }];
        return [{ type: mark.type }];
      });
      return { type, text: node.text, ...(cleaned.length ? { marks: cleaned } : {}) };
    }
    if (type === 'reportImage') return { type, attrs: { asset: recordId(node.attrs?.asset), width: integer(node.attrs?.width, 18, 100, 74),
      alt: typeof node.attrs?.alt === 'string' ? node.attrs.alt.slice(0, 240) : '' } };
    if (['hardBreak', 'horizontalRule', 'pageBreak'].includes(type)) return { type };
    const allowed = Object.hasOwn(children, type) ? children[type] : null;
    const content = node.content ?? [];
    if (!allowed || !Array.isArray(content) || content.length > 20000 || !content.every((child) => allowed.includes(child?.type))) throw new InputError('This writing document contains an unsupported block.');
    const normalized = content.map((child) => visit(child, depth + 1));
    if (type === 'table' && (!normalized.length || normalized.length > 1000)) throw new InputError('A report table must contain 1 to 1,000 rows.');
    if (type === 'tableRow' && (!normalized.length || normalized.length > 30)) throw new InputError('A report table must contain 1 to 30 columns.');
    if (['tableCell','tableHeader'].includes(type) && !normalized.length) normalized.push({ type:'paragraph' });
    if (type === 'listItem' && normalized[0]?.type !== 'paragraph') normalized.unshift({ type: 'paragraph' });
    if (['doc', 'blockquote'].includes(type) && !normalized.length) normalized.push({ type: 'paragraph' });
    if (['bulletList', 'orderedList'].includes(type) && !normalized.length) normalized.push({ type: 'listItem', content: [{ type: 'paragraph' }] });
    return { type, ...(type === 'heading' ? { attrs: { level: integer(node.attrs?.level, 1, 6, 3) } } : {}),
      ...(['tableCell','tableHeader'].includes(type) ? { attrs:{ colspan:integer(node.attrs?.colspan, 1, 30, 1), rowspan:integer(node.attrs?.rowspan, 1, 1000, 1), colwidth:null } } : {}),
      ...(type === 'orderedList' ? { attrs: { start: integer(node.attrs?.start, 1, 100000, 1) } } : {}), ...(normalized.length ? { content: normalized } : {}) };
  }
  return visit(input, 0);
}

function flowItems(node, select) {
  if (!node) return [];
  return [...select(node), ...(node.content ?? []).flatMap((child) => flowItems(child, select))];
}

export const flowImageIds = (flow) => [...new Set(flowItems(flow, (node) => node.type === 'reportImage' ? [node.attrs.asset] : []))];
function inlineText(node) {
  if (node.type === 'text') return node.text;
  if (node.type === 'hardBreak') return '\n';
  return (node.content ?? []).map(inlineText).join('');
}

export const flowText = (flow) => flowItems(flow, (node) =>
  ['paragraph', 'heading', 'codeBlock'].includes(node.type) ? [inlineText(node)] : []);

export function remapFlowImages(node, remap) {
  if (!node) return undefined;
  if (node.type === 'reportImage') return { ...node, attrs: { ...node.attrs, asset: remap(node.attrs.asset) } };
  return node.content ? { ...node, content: node.content.map((child) => remapFlowImages(child, remap)) } : node;
}
