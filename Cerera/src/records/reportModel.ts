import pageSize from '../../desktop/report-page.json';
import type { DocBlock } from './types';

export const paper = pageSize;
export type ImageFit = 'contain' | 'cover' | 'fill';
export type Bounds = { x: number; y: number; width: number; height: number };
type Positioned = Bounds & { id: string };
type Typography = {
  text: string; font: keyof typeof paper.fonts; size: number; color: string; align: 'left' | 'center' | 'right' | 'justify';
  bold: boolean; italic: boolean; underline: boolean; padding: number; lineHeight: number;
};
export type ReportObject =
  | (Positioned & Typography & ({ kind: 'text' } | { kind: 'link'; url: string }))
  | (Positioned & { kind: 'image'; asset: string; fit: ImageFit });
export type PaperPage = { id: string; margin: number; background: string; image?: string; backgroundFit: ImageFit; objects: ReportObject[] };
export type ReportSheet = { pages: PaperPage[] };
export const clamp = (value: number, min: number, max: number) => Math.round(Math.max(min, Math.min(value, max)) * 10) / 10;
export const blankPage = (): PaperPage => ({ id: crypto.randomUUID(), margin: 56, background: '#ffffff', backgroundFit: 'cover', objects: [] });
export const blankReport = (): ReportSheet => ({ pages: [blankPage()] });

export function textObject(x: number, y: number, text = '', url?: string): Exclude<ReportObject, { kind: 'image' }> {
  return {
    id: crypto.randomUUID(), x, y, width: 315, height: url ? 52 : 105, text,
    font: 'sans', size: 20, color: url ? '#174eaa' : '#1c232a', align: 'left', bold: false, italic: false, underline: Boolean(url), padding: 4, lineHeight: 1.4,
    ...(url ? { kind: 'link', url } : { kind: 'text' }),
  };
}

export function fitObject<T extends ReportObject>(object: T): T {
  const width = clamp(object.width, 18, paper.width);
  const height = clamp(object.height, 18, paper.height);
  return { ...object, width, height, x: clamp(object.x, 0, paper.width - width), y: clamp(object.y, 0, paper.height - height) };
}

export function resizeObject<T extends ReportObject>(object: T, dx: number, dy: number, preserveRatio: boolean): T {
  const maxWidth = paper.width - object.x;
  const maxHeight = paper.height - object.y;
  if (!preserveRatio) return { ...object, width: clamp(object.width + dx, 18, maxWidth), height: clamp(object.height + dy, 18, maxHeight) };
  const { width, height } = object;
  const projected = 1 + (dx * width + dy * height) / (width ** 2 + height ** 2);
  const factor = Math.min(Math.min(maxWidth / width, maxHeight / height), Math.max(Math.max(18 / width, 18 / height), projected));
  return { ...object, width: clamp(width * factor, 18, maxWidth), height: clamp(height * factor, 18, maxHeight) };
}

export function fromBlocks(blocks: DocBlock[], title: string, description: string): ReportSheet {
  const pages = [blankPage()];
  const elements = [
    ...(title ? [{ kind: 'heading' as const, text: title }] : []),
    ...(description ? [{ kind: 'markdown' as const, text: description }] : []),
    ...blocks.filter((block) => block.text.trim() || block.kind === 'image'),
  ];
  let page = pages[0];
  let y = page.margin;
  for (const block of elements) {
    const isHeading = block.kind === 'heading';
    const image = 'ref' in block && block.kind === 'image' && block.ref;
    const fontSize = isHeading ? 27 : 18;
    const innerWidth = paper.width - page.margin * 2;
    const rows = block.text.split('\n').reduce((total, line) => total + Math.max(1, Math.ceil(line.length / (innerWidth / (fontSize * .57)))), 0);
    const height = image ? 240 : Math.min(paper.height - page.margin * 2, Math.ceil(rows * fontSize * 1.45 + 15));
    if (y + height > paper.height - page.margin) {
      if (pages.length >= paper.maxPages) break;
      page = blankPage();
      pages.push(page);
      y = page.margin;
    }
    if (image) page.objects.push({ id: crypto.randomUUID(), kind: 'image', asset: image, x: page.margin, y, width: innerWidth, height, fit: 'contain' });
    else page.objects.push({ ...textObject(page.margin, y, block.text.slice(0, paper.maxText)), kind: 'text', width: innerWidth, height, size: fontSize, bold: isHeading });
    y += height + 12;
  }
  return { pages };
}
