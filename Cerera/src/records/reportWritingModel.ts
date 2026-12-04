import type { JSONContent } from '@tiptap/core';
import type { ReportSheet } from './reportModel';
import type { DocBlock } from './types';

export const writingStyles = ['Основной текст', 'Название', 'Субтитр', 'Заголовок', 'Подзаголовок', 'Раздел', 'Подраздел'] as const;

export const emptyWriting = (): JSONContent => ({ type: 'doc', content: [{ type: 'paragraph' }] });
const paragraph = (value: string, url?: string): JSONContent => ({ type: 'paragraph', content: value ? [
  { type: 'text', text: value, ...(url ? { marks: [{ type: 'link', attrs: { href: url } }] } : {}) },
] : [] });
const image = (asset: string, width = 74): JSONContent => ({ type: 'reportImage', attrs: { asset, width } });
const heading = (level: number, text: string): JSONContent => ({ ...paragraph(text), type: 'heading', attrs: { level } });

export function writingFromBlocks(blocks: DocBlock[], title = '', description = ''): JSONContent {
  const result: JSONContent[] = [...(title ? [heading(1, title)] : []), ...(description ? [paragraph(description)] : [])];
  for (const block of blocks) {
    if (block.kind === 'heading') result.push(heading(block.level + 2, block.text));
    else if (block.kind === 'divider') result.push({ type: 'horizontalRule' });
    else if (block.kind === 'image' && block.ref) result.push(image(block.ref), ...(block.text ? [paragraph(block.text)] : []));
    else if (block.text) result.push(...block.text.split(/\r?\n/).map(line => paragraph(line)));
  }
  return { type: 'doc', content: [...result, { type: 'paragraph' }] };
}

export function writingFromSheet(sheet: ReportSheet): JSONContent {
  const content: JSONContent[] = [];
  for (const [index, page] of sheet.pages.entries()) {
    if (index) content.push({ type: 'pageBreak' });
    const objects = [...page.objects].sort((a, b) => a.y - b.y || a.x - b.x);
    if (page.image && !objects.length) content.push(image(page.image, 100));
    for (const object of objects) {
      if (object.kind === 'image') content.push(image(object.asset, Math.max(18, Math.min(100, Math.round(object.width * 100 / Math.max(1, 794 - page.margin * 2))))));
      else if (object.text || object.kind === 'link') {
        const value = object.text || (object.kind === 'link' ? object.url : '');
        if (object.kind === 'text' && object.size >= 24 && value.length <= 230) content.push(heading(object.size >= 42 ? 1 : object.size >= 30 ? 3 : 4, value));
        else content.push(...value.split(/\r?\n/).map(line => paragraph(line, object.kind === 'link' ? object.url : undefined)));
      }
    }
  }
  return { type: 'doc', content: [...content, { type: 'paragraph' }] };
}

export function writingText(node?: JSONContent): string {
  return node?.text ?? node?.content?.map(writingText).join(node.type === 'doc' ? '\n' : '') ?? '';
}
