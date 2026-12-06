import { markdown } from './document-markdown.mjs';
import { translate } from './localization.mjs';

const paragraph = text => ({ type: 'paragraph', content: String(text).split(/\r?\n/).flatMap((line, i) => [
  ...(i ? [{ type: 'hardBreak' }] : []), ...(line ? [{ type: 'text', text: line }] : []),
]) });
const heading = (text, level = 4) => ({ ...paragraph(text), type: 'heading', attrs: { level } });

// Parse with the same Markdown rules as dossier PDF export, retaining editable structure.
export function markdownFlow(text) {
  const root = { type: 'doc', content: [] }, stack = [root];
  const types = { paragraph: 'paragraph', heading: 'heading', bullet_list: 'bulletList', ordered_list: 'orderedList',
    list_item: 'listItem', blockquote: 'blockquote', table: 'table', tr: 'tableRow', th: 'tableHeader', td: 'tableCell' };
  const markTypes = { strong: 'bold', em: 'italic', s: 'strike', u: 'underline', link: 'link' };
  const append = node => stack.at(-1).content.push(node);
  for (const token of markdown.parse(text, {})) {
    if (token.type === 'inline') {
      const marks = [];
      for (const child of token.children) {
        const base = child.type.replace(/_(open|close)$/, ''), type = markTypes[base];
        if (type && child.nesting === 1) marks.push({ type, ...(type === 'link' ? { attrs: { href: child.attrGet('href') } } : {}) });
        else if (type && child.nesting === -1) marks.splice(marks.findLastIndex(mark => mark.type === type), 1);
        else if (['softbreak', 'hardbreak'].includes(child.type)) append({ type: 'hardBreak' });
        else if (child.content) append({ type: 'text', text: child.content,
          ...((marks.length || child.type === 'code_inline') ? { marks: [...marks, ...(child.type === 'code_inline' ? [{ type: 'code' }] : [])] } : {}) });
      }
    } else if (['fence', 'code_block'].includes(token.type)) append({ type: 'codeBlock', content: token.content ? [{ type: 'text', text: token.content }] : [] });
    else if (token.type === 'hr') append({ type: 'horizontalRule' });
    else if (['thead_open', 'thead_close', 'tbody_open', 'tbody_close'].includes(token.type)) continue;
    else if (token.nesting === 1) {
      const type = types[token.type.replace(/_open$/, '')];
      if (!type) continue;
      const node = { type, content: [], ...(type === 'heading' ? { attrs: { level: Number(token.tag.slice(1)) } } : {}),
        ...(type === 'orderedList' ? { attrs: { start: Number(token.attrGet('start') ?? 1) } } : {}) };
      append(node); stack.push(node);
      if (['tableHeader', 'tableCell'].includes(type)) { const p = paragraph(''); node.content.push(p); stack.push(p); }
    } else if (token.nesting === -1 && types[token.type.replace(/_close$/, '')]) {
      if (['th_close', 'td_close'].includes(token.type)) stack.pop();
      stack.pop();
    }
  }
  return root.content;
}

export function dossierFlow(item, records, assets, graphs, snapshots = {}, language = 'ru') {
  const t = key => translate(key, language);
  const live = new Map(records.filter(record => !record.deletedAt).map(record => [record.id, record]));
  const content = [heading(item.title, 1), ...(item.description ? [paragraph(item.description)] : [])];
  const sourceIds = new Set();
  for (const block of item.blocks) {
    if (block.kind === 'heading') content.push(heading(block.text, Math.min(6, block.level + 2)));
    else if (block.kind === 'markdown') content.push(...markdownFlow(block.text));
    else if (block.kind === 'divider') content.push({ type: 'horizontalRule' });
    else if (block.kind === 'source') {
      const source = live.get(block.ref);
      if (source) { sourceIds.add(source.id); content.push(paragraph(block.text || source.title)); }
    } else if (['file', 'image'].includes(block.kind)) {
      const file = assets.metadata(item.caseId, block.ref), caption = block.text || file.name;
      if (block.kind === 'image') content.push({ type: 'reportImage', attrs: { asset: file.id, alt: caption, width: 100 } });
      content.push(paragraph(caption));
    } else if (block.kind === 'graph') {
      const graph = graphs.get(item.caseId, block.ref), caption = block.text || graph.title;
      if (snapshots[block.ref]) content.push({ type: 'reportImage', attrs: { asset: snapshots[block.ref], alt: caption, width: 100 } });
      content.push(paragraph(caption));
    }
  }
  for (const ref of item.refs) if (live.get(ref.id)?.kind === 'source') sourceIds.add(ref.id);
  if (sourceIds.size) content.push(heading(t('Sources')), { type: 'orderedList', content: [...sourceIds].map(id => {
    const source = live.get(id), p = paragraph(source.title);
    if (source.fields.url) p.content.push({ type: 'hardBreak' }, { type: 'text', text: source.fields.url, marks: [{ type: 'link', attrs: { href: source.fields.url } }] });
    return { type: 'listItem', content: [p, ...(source.description ? [paragraph(source.description)] : [])] };
  }) });
  if (item.files.length) content.push(heading(t('Evidence files')), { type: 'bulletList', content: item.files.map(id => ({
    type: 'listItem', content: [paragraph(assets.metadata(item.caseId, id).name)],
  })) });
  return { type: 'doc', content: [...content, { type: 'paragraph' }] };
}
