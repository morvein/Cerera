import { boardUrl } from './board-assets.mjs';
import { InputError } from './investigations.mjs';
import pageSize from './report-page.json' with { type: 'json' };

const choice = (value, options) => options.includes(value) ? value : options[0];
const color = (value, fallback) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
const num = (value, min, max, fallback) => Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value * 10) / 10)) : fallback;

function text(value, limit) {
  if (value === undefined) return '';
  if (typeof value !== 'string' || value.length > limit) throw new InputError(`Report text must have at most ${limit} characters per box.`);
  return value;
}

function ordered(value, max, normalize, recordId) {
  if (!Array.isArray(value) || value.length > max) throw new InputError('This report page layout exceeds the supported limits.');
  const ids = new Set();
  return value.map((item) => {
    const id = recordId(item?.id);
    if (ids.has(id)) throw new InputError('The report contains a duplicate page or object.');
    ids.add(id);
    return { id, ...normalize(item) };
  });
}

export function normalizeSheet(input, recordId) {
  if (input === undefined) return undefined;
  if (!input?.pages?.length) throw new InputError('Keep at least one page in the report.');
  return { pages: ordered(input.pages, pageSize.maxPages, (page) => ({
    margin: num(page.margin, 0, 160, 56), background: color(page.background, '#ffffff'),
    ...(page.image ? { image: recordId(page.image) } : {}),
    backgroundFit: choice(page.backgroundFit, ['cover', 'contain', 'fill']),
    objects: ordered(page.objects, pageSize.maxObjects, (object) => {
      const { kind } = object;
      if (!['text', 'link', 'image'].includes(kind)) throw new InputError('Choose a supported report object.');
      const width = num(object.width, 18, pageSize.width, 250);
      const height = num(object.height, 18, pageSize.height, 100);
      const bounds = { kind, width, height, x: num(object.x, 0, pageSize.width - width, 0), y: num(object.y, 0, pageSize.height - height, 0) };
      if (kind === 'image') return { ...bounds, asset: recordId(object.asset), fit: choice(object.fit, ['contain', 'cover', 'fill']) };
      return { ...bounds, text: text(object.text, pageSize.maxText),
        font: choice(object.font, ['sans', 'serif', 'mono']), size: num(object.size, 8, 160, 20),
        color: color(object.color, '#1c232a'), align: choice(object.align, ['left', 'center', 'right', 'justify']),
        bold: object.bold === true, italic: object.italic === true, underline: object.underline === true,
        padding: num(object.padding, 0, 60, 4), lineHeight: num(object.lineHeight, 1, 2.4, 1.4),
        ...(kind === 'link' ? { url: boardUrl(object.url) } : {}),
      };
    }, recordId),
  }), recordId) };
}

export function sheetImageIds(sheet) {
  return [...new Set(sheet?.pages.flatMap((page) => [
    ...(page.image ? [page.image] : []), ...page.objects.flatMap((object) => object.kind === 'image' ? [object.asset] : []),
  ]) ?? [])];
}

export function remapSheetImages(sheet, remap) {
  if (!sheet) return undefined;
  return { pages: sheet.pages.map((page) => ({
    ...page, ...(page.image ? { image: remap(page.image) } : {}),
    objects: page.objects.map((object) => object.kind === 'image' ? { ...object, asset: remap(object.asset) } : object),
  })) };
}

export const sheetText = (sheet) => sheet?.pages.flatMap((page) => page.objects.flatMap((object) => object.kind === 'image' ? [] : [object.text, object.url ?? ''])) ?? [];
