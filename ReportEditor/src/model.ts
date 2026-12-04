import type { JSONContent } from '@tiptap/core'

export const formats = { A4: [210, 297], A5: [148, 210], Letter: [215.9, 279.4], Legal: [215.9, 355.6], Custom: [210, 297] } as const
export type Format = keyof typeof formats
export type Alignment = 'left' | 'center' | 'right'
export interface Background {
  color: string
  asset: string
  fit: 'cover' | 'contain' | 'stretch' | 'center'
  opacity: number
  x: number
  y: number
  watermark: string
  watermarkAsset?: string
  locked: boolean
}

export interface PageSettings {
  format: Format
  width: number
  height: number
  landscape: boolean
  top: number
  bottom: number
  left: number
  right: number
  background: Background
  header: string
  headerLogo?: string
  footer: string
  headerAlign: Alignment
  footerAlign: Alignment
  chromeFont: string
  chromeSize: number
  chromeColor: string
  chromeInset: number
  numbering: '' | '{page}' | 'Стр. {page}' | '{page} / {total}' | 'Стр. {page} из {total}'
  hideCover: boolean
  restartAtBody: boolean
  footnoteRestart: boolean
  noteSize: number
  noteColor: string
  noteLine: number
  noteThickness: number
  noteGap: number
}

export interface Style {
  name: string
  font: string
  size: number
  color: string
  line: number
  before: number
  after: number
}

export interface Source {
  id: string
  title: string
  url: string
  type: string
  author: string
  published: string
  accessed: string
  note: string
  asset: string
}

export interface Report {
  id: string
  title: string
  folder: string
  updated: number
  doc: JSONContent
  page: PageSettings
  pageBackgrounds: Record<string, Background>
  bodyBackground?: Background
  styles: Record<string, Style>
  sources: Source[]
  fonts: { name: string; asset: string; embed: boolean }[]
  cursor: number
  export?: ExportSettings
}

export interface ExportSettings {
  mode: 'all' | 'current' | 'selected' | 'range'
  range: string
  format: 'document' | Format
  quality: 'standard' | 'high'
  background: boolean
  numbers: boolean
  footnotes: boolean
  links: boolean
  bookmarks: boolean
  metadata: boolean
}

export const defaultExport: ExportSettings = {
  mode: 'all', range: '', format: 'document', quality: 'high', background: true,
  numbers: true, footnotes: true, links: true, bookmarks: true, metadata: true,
}
export const defaultBackground: Background = { color: '#ffffff', asset: '', fit: 'cover', opacity: 1, x: 50, y: 50, watermark: '', locked: false }
export const defaultPage: PageSettings = {
  format: 'A4', width: 210, height: 297, landscape: false, top: 24, bottom: 23, left: 25, right: 25,
  background: defaultBackground, header: '', footer: '', headerAlign: 'left', footerAlign: 'left',
  chromeFont: 'Inter Variable', chromeSize: 8, chromeColor: '#53555b', chromeInset: 7,
  numbering: '{page} / {total}', hideCover: false, restartAtBody: false,
  footnoteRestart: false, noteSize: 8, noteColor: '#33363a', noteLine: 30, noteThickness: 1, noteGap: 3,
}

export const pxPerMm = 96 / 25.4
export const systemFonts = ['Inter Variable', 'Source Serif 4 Variable', 'Aptos', 'Arial', 'Bahnschrift', 'Calibri', 'Cambria', 'Candara', 'Consolas', 'Constantia', 'Corbel', 'Courier New', 'Garamond', 'Georgia', 'Segoe UI', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana']
export const fontSizes = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 64]
export const sourceTypes = ['Веб-сайт', 'Социальная сеть', 'Госреестр', 'Публичная база', 'Документ', 'Скриншот', 'Другое']
export const paperStyles: Record<string, Style> = {
  body: { name: 'Основной текст', font: 'Source Serif 4 Variable', size: 11, color: '#191c22', line: 1.48, before: 0, after: 8 },
  title: { name: 'Название отчёта', font: 'Source Serif 4 Variable', size: 36, color: '#15171c', line: 1.08, before: 0, after: 13 },
  subtitle: { name: 'Подзаголовок', font: 'Inter Variable', size: 12, color: '#53555b', line: 1.45, before: 0, after: 18 },
  h1: { name: 'Заголовок 1', font: 'Inter Variable', size: 20, color: '#15171c', line: 1.2, before: 16, after: 9 },
  h2: { name: 'Заголовок 2', font: 'Inter Variable', size: 15, color: '#15171c', line: 1.25, before: 13, after: 7 },
  h3: { name: 'Заголовок 3', font: 'Inter Variable', size: 12, color: '#15171c', line: 1.3, before: 11, after: 6 },
  h4: { name: 'Заголовок 4', font: 'Inter Variable', size: 11, color: '#15171c', line: 1.3, before: 10, after: 6 },
  caption: { name: 'Подпись', font: 'Inter Variable', size: 8, color: '#515761', line: 1.4, before: 0, after: 7 },
  quote: { name: 'Цитата', font: 'Source Serif 4 Variable', size: 10.5, color: '#454952', line: 1.45, before: 5, after: 10 },
  footnote: { name: 'Текст сноски', font: 'Inter Variable', size: 8, color: '#33363a', line: 1.32, before: 0, after: 2 },
}

export const reportTemplates = [
  { name: 'Пустой отчёт', headings: [] },
  { name: 'OSINT-расследование', headings: ['Краткое резюме', 'Предмет и методы', 'Контекст', 'Ключевые выводы', 'Доказательства', 'Анализ', 'Заключение', 'Источники', 'Приложение'] },
  { name: 'Цифровой след', headings: ['Объект и рамки', 'Профили', 'Активность', 'Связи', 'Источники'] },
  { name: 'Досье на лицо', headings: ['Резюме', 'Идентификация', 'Хронология', 'Связи', 'Источники'] },
  { name: 'Исследование компании', headings: ['Резюме', 'Регистрация и собственность', 'Деятельность', 'Связи и риски', 'Источники'] },
  { name: 'Расследование инцидента', headings: ['Описание инцидента', 'Хронология', 'Артефакты', 'Анализ', 'Заключение'] },
  { name: 'Отчёт о доказательствах', headings: ['Предмет', 'Реестр доказательств', 'Происхождение', 'Оценка', 'Приложение'] },
  { name: 'Исследовательская работа', headings: ['Аннотация', 'Введение', 'Методология', 'Результаты', 'Обсуждение', 'Библиография'] },
]

export const textNode = (text: string): JSONContent[] => text ? [{ type: 'text', text }] : []
export const paragraph = (text = ''): JSONContent => ({ type: 'paragraph', content: textNode(text) })
export const section = (content: JSONContent[] = [paragraph()]): JSONContent => ({ type: 'sheetSection', attrs: { id: crypto.randomUUID() }, content })

export function newReport(title: string, folder = '', headings: string[] = []): Report {
  const content: JSONContent[] = [{ type: 'heading', attrs: { level: 1, styleId: 'title' }, content: textNode(title) }, paragraph()]
  for (const heading of headings) content.push({ type: 'heading', attrs: { level: 2, styleId: 'h2' }, content: textNode(heading) }, paragraph())
  return { id: crypto.randomUUID(), title, folder, updated: Date.now(), doc: { type: 'doc', content: [section(content)] }, page: structuredClone(defaultPage), styles: {}, sources: [], fonts: [], pageBackgrounds: {}, cursor: title.length + 4 }
}

export function numeric(value: unknown, fallback: number, min: number, max: number) {
  const number = Number(value)
  return value === '' || value === null || !Number.isFinite(number) ? fallback : Math.min(max, Math.max(min, number))
}

export function pageGeometry(input: PageSettings) {
  const dimensions = input.format === 'Custom' ? [numeric(input.width, 210, 75, 600), numeric(input.height, 297, 75, 600)] : formats[input.format] ?? formats.A4
  const [width, height] = input.landscape ? [dimensions[1], dimensions[0]] : dimensions
  const left = numeric(input.left, 25, 5, width - 35)
  const right = numeric(input.right, 25, 5, width - left - 30)
  const top = numeric(input.top, 24, 5, height - 45)
  const bottom = numeric(input.bottom, 23, 5, height - top - 40)
  return { width: width * pxPerMm, height: height * pxPerMm, left: left * pxPerMm, right: right * pxPerMm, top: top * pxPerMm, bottom: bottom * pxPerMm, widthMm: width, heightMm: height }
}

export function assetUrl(hash: unknown) {
  return typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash) ? `report://app/asset/${hash}` : ''
}

export function safeUrl(input: unknown) {
  if (typeof input !== 'string' || !input.trim()) return ''
  try {
    const url = new URL(input.trim())
    return ['https:', 'http:', 'mailto:'].includes(url.protocol) ? url.href : ''
  } catch { return '' }
}

export function safeColor(input: unknown, fallback = '#191c22') {
  return typeof input === 'string' && /^#[\da-f]{3}(?:[\da-f]{3})?$/i.test(input) ? input : fallback
}

export function cssFont(input: unknown) {
  return `"${String(input ?? '').replace(/[^\p{L}\p{N} _.-]/gu, '')}", "Segoe UI", Georgia, serif`
}

export function parsePageRange(input: string, total: number): number[] {
  const pages = new Set<number>()
  for (const item of input.split(',')) {
    const match = /^\s*(\d+)\s*(?:[-–]\s*(\d+)\s*)?$/.exec(item)
    if (!match) throw new Error('Укажите диапазон в виде 1–3, 5.')
    const first = Number(match[1]), last = Number(match[2] ?? match[1])
    if (first < 1 || last < first || last > total) throw new Error(`Доступные страницы: 1–${total}.`)
    for (let page = first; page <= last; page++) pages.add(page - 1)
  }
  return [...pages].sort((a, b) => a - b)
}

export function normalizeReport(report: Report): Report {
  return {
    ...report, page: { ...defaultPage, ...report.page, background: { ...defaultBackground, ...report.page?.background } },
    styles: report.styles && typeof report.styles === 'object' ? report.styles : {},
    sources: Array.isArray(report.sources) ? report.sources.filter(item => typeof item?.id === 'string' && typeof item.title === 'string') : [],
    fonts: Array.isArray(report.fonts) ? report.fonts.filter(font => typeof font?.name === 'string' && assetUrl(font.asset)) : [],
    pageBackgrounds: report.pageBackgrounds && typeof report.pageBackgrounds === 'object' ? report.pageBackgrounds : {},
    cursor: numeric(report.cursor, 2, 1, Number.MAX_SAFE_INTEGER),
  }
}
