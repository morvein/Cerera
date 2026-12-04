import { assetUrl, cssFont, defaultExport, numeric, paperStyles, safeColor, safeUrl } from './model'
import type { ExportSettings, Report } from './model'
import { backgroundCss, notesElement, pageLabels } from './pagination'
import type { Layout, Page, Part } from './pagination'

const styleIdPattern = /^[a-z0-9-]+$/
const safeFontName = (name: unknown) => String(name ?? '').replace(/[^\p{L}\p{N} _.-]/gu, '')

export function stylesheet(report: Report) {
  const rules: string[] = []
  for (const font of report.fonts) {
    const src = assetUrl(font.asset)
    if (src) rules.push(`@font-face{font-family:"${safeFontName(font.name)}";src:url("${src}");font-display:swap;}`)
  }
  for (const [id, appearance] of Object.entries({ ...paperStyles, ...report.styles })) {
    if (!styleIdPattern.test(id) || !appearance || typeof appearance !== 'object') continue
    const fallback = id === 'body' ? ':not([data-style-id]),[data-style-id="body"]' : `[data-style-id="${id}"]`
    const properties = `--block-font:${cssFont(appearance.font)};--block-size:${numeric(appearance.size, 11, 4, 144)}pt;--block-color:${safeColor(appearance.color)};--block-line:${numeric(appearance.line, 1.45, .8, 4)};--block-before:${numeric(appearance.before, 0, 0, 150)}pt;--block-after:${numeric(appearance.after, 8, 0, 150)}pt;`
    if (id === 'body') rules.push(`.report-prose p:is(${fallback}){${properties}}`)
    else if (id === 'quote') rules.push(`.report-prose blockquote,.report-prose ${fallback}{${properties}--quote-default-size:${numeric(appearance.size, 10.5, 4, 144)}pt;--quote-default-color:${safeColor(appearance.color)};--quote-default-font:${cssFont(appearance.font)};}`)
    else if (/^h[1-4]$/.test(id)) rules.push(`.report-prose ${id}:not([data-style-id]),.report-prose ${fallback}{${properties}}`)
    else rules.push(`.report-prose ${fallback}{${properties}}`)
  }
  return rules.join('\n')
}

export function paperUnder(page: Page, include = true) {
  const under = document.createElement('div')
  under.className = 'paper-page paper-under'
  under.style.cssText = `width:${page.geometry.width}px;height:${page.geometry.height}px;top:${page.y}px`
  if (include) {
    const bg = backgroundCss(page)
    under.style.backgroundColor = bg.color
    if (bg.image) {
      const appearance = document.createElement('div')
      appearance.className = 'paper-background'
      appearance.style.cssText = `${bg.overlay};background-image:url("${bg.image}")`
      under.append(appearance)
    }
    if (bg.watermark || bg.watermarkImage) {
      const watermark = document.createElement('div')
      watermark.className = 'paper-watermark'
      watermark.textContent = bg.watermark
      if (bg.watermarkImage) {
        const image = document.createElement('img')
        image.src = bg.watermarkImage
        image.alt = ''
        watermark.append(image)
      }
      under.append(watermark)
    }
  }
  return under
}

export function paperOver(page: Page, total: number, title: string, settings = defaultExport, action?: Parameters<typeof notesElement>[2]) {
  const over = document.createElement('div')
  over.className = 'paper-over'
  const geometry = page.geometry
  over.style.cssText = `width:${geometry.width}px;height:${geometry.height}px;top:${page.y}px`
  const labels = pageLabels(page, total, title)
  const edge = numeric(page.settings.chromeInset, 7, 1, 30) * 96 / 25.4
  const chrome = `left:${geometry.left}px;right:${geometry.right}px;font-family:${cssFont(page.settings.chromeFont)};font-size:${numeric(page.settings.chromeSize, 8, 6, 32)}pt;color:${safeColor(page.settings.chromeColor)}`
  function place(text: string, corner: 'header' | 'footer', extra: string, logo: string) {
    if (!text && !extra && !logo) return
    const line = document.createElement('div')
    line.className = `paper-chrome paper-${corner}`
    const align = corner === 'header' ? page.settings.headerAlign : page.settings.footerAlign
    line.style.cssText = `${chrome};${corner === 'header' ? 'top' : 'bottom'}:${edge}px;justify-content:${extra && text ? 'space-between' : align === 'center' ? 'center' : align === 'right' || extra ? 'flex-end' : 'flex-start'}`
    if (logo) {
      const image = document.createElement('img')
      image.src = logo
      image.alt = ''
      line.append(image)
    }
    if (text) {
      const caption = document.createElement('span')
      caption.className = 'paper-chrome-text'
      caption.textContent = text
      line.append(caption)
    }
    if (extra) {
      const number = document.createElement('span')
      number.className = 'paper-number'
      number.textContent = extra
      line.append(number)
    }
    over.append(line)
  }
  place(labels.header, 'header', '', labels.logo)
  place(labels.footer, 'footer', settings.numbers ? labels.number : '', '')
  if (page.notes.length && settings.footnotes) {
    const notes = notesElement(page.notes, page.settings, action)
    notes.style.position = 'absolute'
    notes.style.left = `${geometry.left}px`
    notes.style.right = `${geometry.right}px`
    notes.style.bottom = `${page.bodyBottom}px`
    over.append(notes)
  }
  return over
}

function cleanBlock(element: HTMLElement, page: Page, part: Part, settings: ExportSettings) {
  const clone = element.cloneNode(true) as HTMLElement
  clone.style.width = '100%'
  clone.style.marginInline = '0'
  clone.querySelectorAll('.flow-spacer,.column-resize-handle,.image-resize,.ProseMirror-gapcursor,.ProseMirror-separator').forEach(item => item.remove())
  for (const item of [clone, ...clone.querySelectorAll<HTMLElement>('*')]) {
    item.classList.remove('ProseMirror-selectednode', 'selectedCell', 'resize-cursor')
    for (const attr of ['contenteditable', 'draggable', 'data-signature', 'data-report-figure', 'data-note-text', 'data-note-url', 'data-note-source', 'data-label']) item.removeAttribute(attr)
    if (item.matches('a[href]')) {
      const href = item.getAttribute('href') ?? ''
      if (!settings.links || (!href.startsWith('#') && !safeUrl(href))) item.removeAttribute('href')
    }
  }
  if (part.block.heading && !part.start) clone.id = part.block.heading.id
  if (!settings.footnotes) clone.querySelectorAll('.note-ref').forEach(note => { (note as HTMLElement).style.visibility = 'hidden' })
  else if (settings.links) {
    const available = new Set(page.notes.filter(note => !note.continued).map(note => note.id))
    for (const node of clone.querySelectorAll<HTMLElement>('.note-ref')) {
      const id = String(node.dataset.noteId).replace(/[^a-z0-9-]/gi, '')
      if (!available.has(id)) continue
      const link = document.createElement('a')
      link.id = `ref-${id}`
      link.href = `#note-${id}`
      link.textContent = node.textContent
      node.replaceChildren(link)
    }
  }
  return clone
}

export function renderPage(page: Page, layout: Layout, report: Report, settings = defaultExport, thumbnail = false) {
  const sheet = document.createElement('article')
  sheet.className = thumbnail ? 'print-sheet thumb-sheet' : 'print-sheet'
  const { geometry } = page
  sheet.style.cssText = `width:${geometry.width}px;height:${geometry.height}px;--content-limit:${Math.max(25, geometry.height - page.bodyTop - page.bodyBottom - 55)}px`
  const under = paperUnder(page, settings.background)
  under.style.top = '0'
  const prose = document.createElement('div')
  prose.className = 'report-prose'
  for (const part of page.parts) {
    const top = page.bodyTop + part.y
    const clipped = document.createElement('div')
    clipped.className = 'print-part'
    clipped.style.cssText = `top:${top}px;left:${geometry.left + part.block.left}px;width:${part.block.elementWidth}px;height:${Math.max(0, part.end - part.start)}px`
    const content = document.createElement('div')
    content.className = 'part-content'
    content.style.top = `${-part.start}px`
    const clone = cleanBlock(part.block.el, page, part, settings)
    content.append(clone)
    clipped.append(content)
    if (part.repeatedHeader) {
      const header = document.createElement('div')
      header.className = 'print-part'
      header.style.cssText = `top:${top - part.block.headerHeight}px;left:${geometry.left + part.block.left}px;width:${part.block.elementWidth}px;height:${part.block.headerHeight}px`
      const table = clone.querySelector('table')?.cloneNode(true) as HTMLTableElement | undefined
      if (table) {
        Array.from(table.rows).slice(1).forEach(row => row.remove())
        table.querySelectorAll('[id]').forEach(item => item.removeAttribute('id'))
        header.append(table)
        prose.append(header)
      }
    }
    prose.append(clipped)
  }
  const over = paperOver(page, layout.pages.length, report.title, settings)
  over.style.top = '0'
  if (!settings.links) for (const link of over.querySelectorAll('a')) link.removeAttribute('href')
  sheet.append(under, prose, over)
  return sheet
}

export async function preflight(layout: Layout, report: Report, indices: number[], settings: ExportSettings, localFonts: string[] = []) {
  const problems: { page?: number; text: string }[] = []
  const checked = new Set<string>()
  async function check(asset: string, page: number) {
    if (!asset || checked.has(asset)) return
    checked.add(asset)
    if (!assetUrl(asset) || !(await window.desktop.assetExists(asset))) problems.push({ page, text: 'Отсутствует локальное вложение.' })
  }
  const pending: Promise<void>[] = []
  const fontsUsed = new Set<string>()
  for (const index of indices) {
    const page = layout.pages[index]
    if (page.issue) problems.push({ page: index, text: page.issue })
    if (settings.background) for (const asset of [page.settings.background.asset, page.settings.background.watermarkAsset]) if (asset) pending.push(check(asset, index))
    if (page.settings.headerLogo) pending.push(check(page.settings.headerLogo, index))
    for (const part of page.parts) {
      const node = part.block.node
      const style = report.styles[node.attrs.styleId] ?? paperStyles[node.attrs.styleId || (node.type.name === 'heading' ? `h${node.attrs.level}` : 'body')]
      if (style) fontsUsed.add(style.font)
      if (node.attrs.quoteFont) fontsUsed.add(node.attrs.quoteFont)
      for (const asset of [node.attrs.asset, node.attrs.asset2]) if (asset) pending.push(check(asset, index))
      node.descendants(child => {
        if (child.attrs.asset) pending.push(check(child.attrs.asset, index))
        for (const mark of child.marks) if (mark.attrs.fontFamily) fontsUsed.add(mark.attrs.fontFamily)
      })
    }
    fontsUsed.add(page.settings.chromeFont)
  }
  for (const font of report.fonts) if (fontsUsed.has(font.name)) {
    if (!font.embed) problems.push({ text: `Встраивание шрифта «${font.name}» ограничено. Выберите другой шрифт для PDF.` })
    pending.push(check(font.asset, indices[0]))
  }
  if (localFonts.length) {
    const available = new Set(['Inter Variable','Source Serif 4 Variable',...localFonts,...report.fonts.map(font => font.name)].map(font => font.toLocaleLowerCase()))
    for (const font of fontsUsed) if (font && !available.has(font.toLocaleLowerCase())) problems.push({ text: `Шрифт «${font}» отсутствует. Установите его или выберите другое семейство.` })
  }
  await Promise.all(pending)
  return problems
}

async function optimizeImages(container: HTMLElement, quality: ExportSettings['quality']) {
  const cache = new Map<string, Promise<string | null>>()
  for (const element of container.querySelectorAll<HTMLImageElement>('img')) {
    const width = Math.max(1, Math.ceil(parseFloat(element.closest<HTMLElement>('.print-part')?.style.width ?? '800') * 1.5))
    const key = `${element.src}:${width}`
    if (!cache.has(key)) cache.set(key, prepareImage(element.src, width, quality))
  }
  await Promise.all(cache.values())
  await Promise.all(Array.from(container.querySelectorAll<HTMLImageElement>('img'), async element => {
    const width = Math.max(1, Math.ceil(parseFloat(element.closest<HTMLElement>('.print-part')?.style.width ?? '800') * 1.5))
    const src = await cache.get(`${element.src}:${width}`)
    if (src) element.src = src
  }))
}

async function prepareImage(src: string, width: number, quality: ExportSettings['quality']) {
  const meta = await fetch(src)
  const mime = meta.headers.get('Content-Type') ?? ''
  if (mime !== 'image/gif' && (quality === 'high' || mime === 'image/svg+xml')) return null
  const blob = await meta.blob()
  const bitmap = await createImageBitmap(blob)
  try {
    const scale = quality === 'high' ? 1 : Math.min(1, width / bitmap.width)
    if (scale === 1 && mime !== 'image/gif') return null
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL(mime === 'image/jpeg' ? 'image/jpeg' : 'image/png', 0.9)
  } finally { bitmap.close() }
}

export async function printHtml(layout: Layout, report: Report, indices: number[], settings: ExportSettings) {
  const result = document.implementation.createHTMLDocument(settings.metadata ? report.title : '')
  const widths = new Map<string, string>()
  const sheets = document.createElement('main')
  for (const index of indices) {
    const page = layout.pages[index]
    const element = renderPage(page, layout, report, settings)
    const dimensions = `${page.geometry.widthMm.toFixed(4)}mm ${page.geometry.heightMm.toFixed(4)}mm`
    if (!widths.has(dimensions)) widths.set(dimensions, `sheet${widths.size + 1}`)
    element.style.setProperty('page', widths.get(dimensions)!)
    sheets.append(element)
  }
  const targets = new Set(Array.from(sheets.querySelectorAll('[id]'), el => el.id))
  for (const link of sheets.querySelectorAll('a[href^="#"]')) if (!targets.has((link.getAttribute('href') ?? '').slice(1))) link.removeAttribute('href')
  await optimizeImages(sheets, settings.quality)
  for (const sheet of Array.from(document.styleSheets)) if (sheet.href) {
    const link = result.createElement('link')
    link.rel = 'stylesheet'
    link.href = sheet.href
    result.head.append(link)
  }
  const charset = result.createElement('meta')
  charset.setAttribute('charset', 'utf-8')
  result.head.prepend(charset)
  const styles = result.createElement('style')
  styles.textContent = `html,body,main{margin:0!important;padding:0!important;height:auto!important;overflow:visible!important;background:white!important;display:block!important}.print-sheet .paper-under{box-shadow:none}${Array.from(widths, ([size, name]) => `@page ${name}{size:${size};margin:0}`).join('')}${stylesheet(report)}`
  result.head.append(styles)
  result.body.append(sheets)
  return `<!doctype html>${result.documentElement.outerHTML}`
}
