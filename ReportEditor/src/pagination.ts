import type { Editor } from '@tiptap/core'
import { translateText as t } from './i18n'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { paginationKey } from './editor'
import { assetUrl, cssFont, defaultBackground, numeric, pageGeometry, safeColor, safeUrl } from './model'
import type { PageSettings, Report } from './model'

export const pageGap = 25
const tolerance = 0.65
type Geometry = ReturnType<typeof pageGeometry>
export interface Note { id: string; number: number; text: string; url: string; pos: number; continued?: boolean }
export interface Heading { id: string; text: string; level: number; pos: number; page: number }
interface Boundary { offset: number; pos: number; row?: HTMLTableRowElement; directoryIndex?: number }
interface Block { node: PMNode; el: HTMLElement; pos: number; height: number; boundaries?: Boundary[]; notes: Note[]; heading?: Heading; elementWidth: number; left: number; headerHeight: number }
export interface Part { block: Block; start: number; end: number; from: number; to: number; y: number; repeatedHeader: boolean }
export interface Page {
  index: number; y: number; geometry: Geometry; settings: PageSettings; bodyTop: number; bodyBottom: number;
  used: number; parts: Part[]; notes: Note[]; section: string; issue?: string
}
export interface Layout { pages: Page[]; headings: Heading[]; width: number; height: number; positions: Map<number, number>; duration: number }

export const blankLayout: Layout = { pages: [], headings: [], width: 794, height: 0, positions: new Map(), duration: 0 }

function nodeChildren(node: PMNode, start: number) {
  const children: { node: PMNode; pos: number }[] = []
  node.forEach((child, offset) => children.push({ node: child, pos: start + offset }))
  return children
}

function rect(element: Element, zoom: number) {
  const value = element.getBoundingClientRect()
  return { top: value.top / zoom, left: value.left / zoom, width: value.width / zoom, height: value.height / zoom }
}

function lineBoundaries(editor: Editor, block: Block, zoom: number) {
  const element = block.el
  const origin = rect(element, zoom)
  const range = document.createRange()
  const result: Boundary[] = []
  let lastLine = -Infinity
  const walk = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, {
    acceptNode: node => node.parentElement?.closest('.note-ref, [contenteditable=false], .ProseMirror-widget') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  })
  let current = walk.nextNode()
  while (current) {
    const text = current.textContent ?? ''
    // Find changes in rendered line geometry, including mixed inline fonts.
    for (let index = 0; index < text.length;) {
      const length = (text.codePointAt(index) ?? 0) > 0xffff ? 2 : 1
      range.setStart(current, index)
      range.setEnd(current, index + length)
      const visible = range.getClientRects()[0]
      if (visible?.height && visible.width > 0.05) {
        const y = (visible.top + visible.height * 0.65) / zoom - origin.top
        if (y > lastLine + Math.max(4, visible.height / zoom * 0.48)) {
          if (lastLine >= 0) {
            const pos = editor.view.posAtDOM(current, index)
            const offset = Math.max(0, visible.top / zoom - origin.top - 1)
            if (pos > (result.at(-1)?.pos ?? block.pos) && offset > (result.at(-1)?.offset ?? 0) + 2) result.push({ offset, pos })
          }
          lastLine = y
        }
      }
      index += length
    }
    current = walk.nextNode()
  }
  return result
}

function splitBoundaries(editor: Editor, block: Block, zoom: number): Boundary[] {
  if (block.boundaries) return block.boundaries
  const { node, el, pos } = block
  const top = rect(el, zoom).top
  const name = node.type.name
  if (name === 'table') {
    const rows = Array.from(el.querySelectorAll<HTMLTableRowElement>('tr')).filter(row => row.closest('table') === el.querySelector('table'))
    if (rows[0]?.children.length && [...rows[0].children].every(cell => cell.tagName === 'TH')) block.headerHeight = rect(rows[0], zoom).height
    let occupiedUntil = 0
    block.boundaries = nodeChildren(node, pos + 1).flatMap((row, index) => {
      const dom = rows[index]
      const allowed = index > (block.headerHeight ? 1 : 0) && index >= occupiedUntil
      row.node.forEach(cell => { occupiedUntil = Math.max(occupiedUntil, index + Number(cell.attrs.rowspan ?? 1)) })
      return dom && allowed ? [{ offset: rect(dom, zoom).top - top, pos: row.pos, row: dom }] : []
    })
  } else if (name === 'directoryBlock') {
    block.boundaries = Array.from(el.querySelectorAll<HTMLElement>('.directory-entry')).flatMap((item, index) => index > 0 ? [{ offset: rect(item, zoom).top - top, pos, directoryIndex: index }] : [])
  } else if (['bulletList', 'orderedList', 'blockquote', 'analysisBlock'].includes(name)) {
    block.boundaries = nodeChildren(node, pos + 1).flatMap((child, index) => {
      const dom = editor.view.nodeDOM(child.pos)
      return index && dom instanceof HTMLElement ? [{ offset: rect(dom, zoom).top - top, pos: child.pos }] : []
    })
    if (!block.boundaries.length && (name === 'blockquote' || name === 'analysisBlock')) block.boundaries = lineBoundaries(editor, block, zoom)
  } else if (node.isTextblock) block.boundaries = lineBoundaries(editor, block, zoom)
  else block.boundaries = []
  return block.boundaries
}

export function notesElement(notes: Note[], settings: PageSettings, action?: (note: Note) => void) {
  const container = document.createElement('aside')
  container.className = 'page-notes'
  container.style.cssText = `--note-font-size:${numeric(settings.noteSize, 8, 6, 18)}pt;--note-color:${safeColor(settings.noteColor)};--note-line:${numeric(settings.noteLine, 30, 5, 100)}%;--note-thickness:${numeric(settings.noteThickness, 1, 0, 6)}px;--note-gap:${numeric(settings.noteGap, 3, 1, 24)}px`
  for (const note of notes) {
    const line = document.createElement('div')
    line.className = 'note-line'
    line.id = note.continued ? '' : `note-${note.id}`
    const marker = document.createElement('a')
    marker.className = 'note-number'
    marker.href = `#ref-${note.id}`
    marker.textContent = `${note.number}${note.continued ? t(' · продолж.') : ''}`
    if (action) marker.onclick = event => { event.preventDefault(); action(note) }
    const content = document.createElement('span')
    content.textContent = note.text
    if (note.url) {
      const link = document.createElement('a')
      link.href = note.url
      link.textContent = note.url.length > 180 ? `${note.url.slice(0,177)}…` : note.url
      content.append(note.text ? ' ' : '', link)
    }
    line.append(marker, content)
    container.append(line)
  }
  return container
}

function noteMeasurer(prose: HTMLElement) {
  const measure = document.createElement('div')
  measure.className = 'note-measure'
  prose.after(measure)
  const cache = new Map<string, number>()
  return { element: measure, height: (notes: Note[], width: number, settings: PageSettings) => {
    if (!notes.length) return 0
    const key = `${width}|${settings.noteSize}|${settings.noteGap}|${settings.noteThickness}|${notes.map(note => `${note.number}:${note.continued ?? false}:${note.text}:${note.url}`).join('\u001e')}`
    const existing = cache.get(key)
    if (existing !== undefined) return existing
    measure.style.width = `${width}px`
    measure.replaceChildren(notesElement(notes, settings))
    const height = measure.firstElementChild!.clientHeight + 1
    if (cache.size > 3000) cache.clear()
    cache.set(key, height)
    return height
  } }
}

function setText(root: Element, selector: string, text: string) {
  const target = root.querySelector(selector)
  if (target && target.textContent !== text) target.textContent = text
}

function renderDirectory(root: HTMLElement, node: PMNode, headings: Heading[], report: Report) {
  const toc = node.attrs.kind === 'toc'
  const title = String(node.attrs.title || t(toc ? 'Оглавление' : 'Источники'))
  const entries = toc ? headings.filter(heading => heading.level <= numeric(node.attrs.depth, 4, 1, 4)).map(heading => ({ text: heading.text, url: `#${heading.id}`, extra: heading.page < 0 ? '—' : String(heading.page + 1), level: heading.level })) : report.sources.map((source, index) => ({ text: `${index + 1}. ${source.title}`, url: safeUrl(source.url), extra: [source.author, source.published].filter(Boolean).join(' · '), level: 1 }))
  const signature = JSON.stringify([title, entries, node.attrs.dots])
  if (root.dataset.signature === signature) return
  root.dataset.signature = signature
  const heading = document.createElement('div')
  heading.className = 'directory-title'
  heading.textContent = title
  root.replaceChildren(heading)
  if (!entries.length) {
    const empty = document.createElement('span')
    empty.className = 'directory-empty'
    empty.textContent = toc ? 'Добавьте заголовки отчёта' : 'Добавьте источники в реестр'
    root.append(empty)
  }
  for (const entry of entries) {
    const line = document.createElement('div')
    line.className = 'directory-entry'
    line.style.paddingInlineStart = `${(entry.level - 1) * 13}px`
    const label = document.createElement(entry.url ? 'a' : 'span')
    if (label instanceof HTMLAnchorElement) label.setAttribute('href', entry.url)
    label.className = 'directory-label'
    label.textContent = entry.text
    const filler = document.createElement('span')
    filler.className = toc && node.attrs.dots ? 'directory-dots' : 'directory-fill'
    const page = document.createElement('span')
    page.className = toc ? 'directory-number' : 'directory-extra'
    page.textContent = entry.extra
    line.append(label, filler, page)
    root.append(line)
  }
}

function settingsFor(base: PageSettings, override: Partial<PageSettings> | null): PageSettings {
  return { ...base, ...override, background: { ...base.background, ...override?.background } }
}

interface Spacer { pos: number; height: number; row?: HTMLTableRowElement; header?: HTMLTableRowElement; list?: boolean }

function fitRotatedFigures(block: HTMLElement, degrees: number, limit: number, height: number) {
  if (degrees % 360 === 0) return
  const radians = degrees * Math.PI / 180
  const cosine = Math.abs(Math.cos(radians)), sine = Math.abs(Math.sin(radians))
  for (const frame of block.querySelectorAll<HTMLElement>('.figure-media')) {
    const image = frame.querySelector('img')
    if (!image || !image.naturalWidth || !image.naturalHeight) continue
    const available = frame.parentElement!.clientWidth
    const width = height ? available : Math.min(available, image.naturalWidth)
    const unrotatedHeight = height || width * image.naturalHeight / image.naturalWidth
    const rotatedWidth = cosine * width + sine * unrotatedHeight
    const rotatedHeight = sine * width + cosine * unrotatedHeight
    const scale = Math.min(1, available / rotatedWidth, limit / rotatedHeight)
    frame.classList.add('figure-rotated')
    frame.style.width = `${rotatedWidth * scale}px`
    frame.style.height = `${rotatedHeight * scale}px`
    image.style.width = `${width * scale}px`
    image.style.height = `${unrotatedHeight * scale}px`
  }
}

function spacerWidget(spacer: Spacer) {
  const element = document.createElement(spacer.row ? 'tr' : spacer.list ? 'li' : 'span')
  element.className = 'flow-spacer'
  element.contentEditable = 'false'
  element.setAttribute('aria-hidden', 'true')
  element.style.height = `${Math.max(0, spacer.height)}px`
  if (spacer.row) {
    const cell = document.createElement('td')
    cell.colSpan = Array.from(spacer.row.cells).reduce((count, item) => count + item.colSpan, 0)
    if (spacer.header) {
      const repeat = document.createElement('table')
      repeat.className = 'flow-repeat'
      const columns = spacer.header.closest('table')?.querySelector('colgroup')
      if (columns) repeat.append(columns.cloneNode(true))
      repeat.append(document.createElement('tbody'))
      repeat.tBodies[0].append(spacer.header.cloneNode(true))
      cell.append(repeat)
    }
    element.append(cell)
  }
  return element
}

function observer(editor: Editor) { return (editor.view as unknown as { domObserver: { stop(): void; start(): void; flush(): void } }).domObserver }

interface CachedBlock { node: PMNode; width: number; height: number; widthOfElement: number; left: number }

export class Paginator {
  private measurements = new WeakMap<HTMLElement, CachedBlock>()
  private previous = blankLayout
  private version = ''
  private nodeIds = new WeakMap<PMNode, string>()

  invalidate() { this.measurements = new WeakMap() }

  layout(editor: Editor, report: Report, zoom = 1, override?: Partial<PageSettings>): Layout {
    const began = performance.now()
    const prose = editor.view.dom
    const pageSettings = settingsFor(report.page, override ?? null)
    const version = JSON.stringify([pageSettings, report.styles, report.fonts])
    if (this.version !== version) { this.version = version; this.invalidate() }
    const sections = nodeChildren(editor.state.doc, 0)
    const headings: Heading[] = []
    const positions = new Map<number, number>()
    for (const { node, pos } of sections) node.forEach((child, offset) => {
      if (child.type.name !== 'heading' || child.attrs.styleId === 'title') return
      const target = pos + 1 + offset
      let id = this.nodeIds.get(child)
      if (!id) { id = `heading-${crypto.randomUUID()}`; this.nodeIds.set(child, id) }
      headings.push({ id, level: Number(child.attrs.level), pos: target, text: child.textContent.trim() || 'Без названия', page: this.previous.headings.find(item => item.id === id)?.page ?? -1 })
    })
    const headingsAt = new Map(headings.map(item => [item.pos, item]))
    const sourceMap = new Map(report.sources.map(source => [source.id, source]))
    const figureNumbers = new Map<string, number>()
    let figureIndex = 0
    editor.state.doc.descendants(child => { if (child.type.name === 'imageBlock' && child.attrs.numbered) figureNumbers.set(child.attrs.id, ++figureIndex) })
    const pages: Page[] = []
    const spacers: Spacer[] = []
    const internalSpacers: { root: HTMLElement; index: number; spacer: Spacer }[] = []
    let y = 0, maxWidth = 0, noteNumber = 0, figureNumber = 0
    const domObserver = observer(editor)
    domObserver.flush()
    domObserver.stop()
    prose.dataset.measuring = 'true'
    const measure = noteMeasurer(prose)
    try {
      for (const { node: section, pos } of sections) {
        const root = editor.view.nodeDOM(pos)
        if (!(root instanceof HTMLElement)) continue
        const settings = settingsFor(pageSettings, section.attrs.settings)
        if (override) Object.assign(settings, override)
        const sheet = pageGeometry(settings)
        const width = sheet.width - sheet.left - sheet.right
        const coverHeight = numeric(settings.chromeSize, 8, 6, 32) * 1.65
        const bodyTop = Math.max(sheet.top, settings.header || settings.headerLogo ? settings.chromeInset * 3.78 + Math.max(coverHeight, 24) + 9 : sheet.top)
        const bodyBottom = Math.max(sheet.bottom, settings.footer || settings.numbering ? settings.chromeInset * 3.78 + coverHeight + 8 : sheet.bottom)
        const capacity = Math.max(30, sheet.height - bodyTop - bodyBottom)
        const noteHeight = (notes: Note[]) => measure.height(notes, width, settings)
        maxWidth = Math.max(maxWidth, sheet.width)
        root.style.setProperty('--section-width', `${width}px`)
        root.style.setProperty('--section-shift', `${(sheet.left - sheet.right) / 2}px`)
        root.style.setProperty('--content-limit', `${Math.max(25, capacity - 55)}px`)
        root.style.setProperty('--first-top', `${bodyTop}px`)
        if (settings.footnoteRestart) noteNumber = 0
        const origin = rect(root, zoom)
        const blocks: Block[] = []
        for (const entry of nodeChildren(section, pos + 1)) {
          const el = editor.view.nodeDOM(entry.pos)
          if (!(el instanceof HTMLElement)) continue
          const notes: Note[] = []
          entry.node.descendants((child, offset) => {
            if (child.type.name === 'figureRef') {
              const element = editor.view.nodeDOM(entry.pos + 1 + offset)
              const number = figureNumbers.get(child.attrs.target)
              if (element instanceof HTMLElement) element.textContent = number ? `${t('Рис.')} ${number}` : t('Рисунок')
              return
            }
            if (child.type.name !== 'footnote') return
            const source = sourceMap.get(child.attrs.source)
            const targetPos = entry.pos + 1 + offset
            const note = { id: String(child.attrs.id).replace(/[^a-z0-9-]/gi, '') || `note${targetPos}`, number: ++noteNumber, text: String(child.attrs.text || source?.title || ''), url: safeUrl(child.attrs.url || source?.url), pos: targetPos }
            notes.push(note)
            const marker = editor.view.nodeDOM(targetPos)
            if (marker instanceof HTMLElement && marker.textContent !== String(note.number)) marker.textContent = String(note.number)
          })
          if (entry.node.type.name === 'imageBlock') {
            if (entry.node.attrs.numbered) setText(el, '.figure-number', `${t('Рис.')} ${++figureNumber}. `)
            fitRotatedFigures(el, numeric(entry.node.attrs.rotation, 0, -360, 360), Math.max(25, capacity - 55), numeric(entry.node.attrs.height,0,0,1500))
          }
          if (entry.node.type.name === 'directoryBlock') {
            el.querySelectorAll('.flow-spacer').forEach(child => child.remove())
            renderDirectory(el, entry.node, headings, report)
          }
          if (['analysisBlock','blockquote'].includes(entry.node.type.name)) {
            const link = sourceMap.get(entry.node.attrs.source || entry.node.attrs.quoteSource)
            let citation = el.querySelector<HTMLAnchorElement>('.analysis-source')
            if (link && safeUrl(link.url)) {
              if (!citation) { citation = document.createElement('a'); citation.className = 'analysis-source'; citation.contentEditable = 'false'; el.append(citation) }
              citation.href = safeUrl(link.url); citation.textContent = link.title
            } else citation?.remove()
          }
          const cached = this.measurements.get(el)
          const reusable = cached?.node === entry.node && cached.width === width && !notes.length && !el.querySelector('.figure-ref') && !['directoryBlock', 'imageBlock', 'analysisBlock', 'table', 'blockquote'].includes(entry.node.type.name)
          const shape = reusable ? { height: cached.height, width: cached.widthOfElement, left: cached.left + origin.left } : rect(el, zoom)
          if (!reusable) this.measurements.set(el, { node: entry.node, width, height: shape.height, widthOfElement: shape.width, left: shape.left - origin.left })
          blocks.push({ ...entry, el, height: shape.height, elementWidth: shape.width, left: shape.left - origin.left, notes, heading: headingsAt.get(entry.pos), headerHeight: 0 })
        }
        const sectionStart = y
        let page: Page
        function addPage() {
          const index = pages.length
          const background = report.pageBackgrounds[String(index + 1)] ?? (index ? report.bodyBackground : undefined) ?? settings.background ?? defaultBackground
          page = { index, y, geometry: { ...sheet }, settings: { ...settings, background }, bodyTop, bodyBottom, section: String(section.attrs.id), used: 0, parts: [], notes: [] }
          pages.push(page)
          y += page.geometry.height + pageGap
          return page
        }
        let lastEnd = sectionStart + bodyTop
        let needsSpacer = false
        let pending: Note[] = []
        addPage()
        function addNotePages() {
          while (pending.length) {
            addPage()
            const collected = takeNotes(pending, capacity - 5, noteHeight)
            page.notes = collected.fit
            pending = collected.rest
          }
        }
        function advance(pos: number, boundary?: Boundary, block?: Block) {
          addNotePages()
          addPage()
          const repeat = boundary?.row && block?.headerHeight ? block.el.querySelector('tr') ?? undefined : undefined
          const repeatHeight = repeat ? block!.headerHeight : 0
          const list = boundary && ['bulletList', 'orderedList'].includes(block?.node.type.name ?? '')
          const spacer = { pos, height: page.y + bodyTop + repeatHeight - lastEnd, row: boundary?.row, header: repeat, list }
          if (boundary?.directoryIndex != null && block) internalSpacers.push({ root: block.el, index: boundary.directoryIndex, spacer })
          else spacers.push(spacer)
          page.used = repeatHeight
          needsSpacer = false
        }
        for (let blockIndex = 0; blockIndex < blocks.length; blockIndex++) {
          const block = blocks[blockIndex]
          if (block.node.type.name === 'pageBreak') {
            if (page!.parts.length) needsSpacer = true
            positions.set(block.pos, page!.index)
            continue
          }
          if (needsSpacer) advance(block.pos)
          const next = blocks[blockIndex + 1]
          const keepNext = block.node.attrs.keepNext ?? block.node.type.name === 'heading'
          const group = keepNext && next && next.node.type.name !== 'pageBreak' ? next : null
          const groupHeight = group ? Math.min(group.height, Math.max(34, capacity - block.height)) : 0
          const blockNotes = takeNotes(block.notes, capacity * 0.55, noteHeight)
          const ownNotes = blockNotes.fit
          const available = capacity - page!.used - noteHeight([...page!.notes, ...ownNotes])
          const groupNoteHeight = group ? noteHeight([...ownNotes, ...takeNotes(group.notes, capacity * 0.3, noteHeight).fit]) : noteHeight(ownNotes)
          if (page!.parts.length && group && block.height + groupHeight + groupNoteHeight <= capacity && block.height + groupHeight + noteHeight([...page!.notes, ...ownNotes, ...takeNotes(group.notes, capacity * 0.3, noteHeight).fit]) > capacity - page!.used + tolerance) advance(block.pos)
          else if (page!.parts.length && (block.node.attrs.keepTogether ?? block.node.type.name !== 'table') && block.height + noteHeight(ownNotes) <= capacity && block.height > available + tolerance) advance(block.pos)
          positions.set(block.pos, page!.index)
          let start = 0, from = block.pos, repeatedHeader = false
          let done = false
          while (!done) {
            const notes = block.notes.filter(note => note.pos >= from)
            const remainder = block.height - start
            const own = takeNotes(notes, capacity * 0.55, noteHeight)
            const allFit = page!.used + remainder + noteHeight([...page!.notes, ...own.fit]) <= capacity + tolerance
            if (allFit) {
              addPart(block, start, block.height, from, block.pos + block.node.nodeSize, own.fit, repeatedHeader)
              pending.push(...own.rest)
              done = true
              continue
            }
            const canSplit = !(block.node.attrs.keepTogether ?? block.node.type.name !== 'table') || block.height + noteHeight(own.fit) > capacity
            const boundaries = canSplit ? splitBoundaries(editor, block, zoom) : []
            let boundary: Boundary | undefined
            for (let index = boundaries.length - 1; index >= 0; index--) {
              const candidate = boundaries[index]
              const isText = block.node.isTextblock || (['blockquote','analysisBlock'].includes(block.node.type.name) && !candidate.row)
              if (candidate.offset <= start || (candidate.directoryIndex == null && candidate.pos <= from) || (isText && (index === 0 || index >= boundaries.length - 1 || candidate.offset - start < 17 || block.height - candidate.offset < 17))) continue
              const included = takeNotes(notes.filter(note => note.pos < candidate.pos), capacity * 0.55, noteHeight).fit
              if (page!.used + candidate.offset - start + noteHeight([...page!.notes, ...included]) <= capacity + tolerance) { boundary = candidate; break }
            }
            if (boundary) {
              const included = takeNotes(notes.filter(note => note.pos < boundary!.pos), capacity * 0.55, noteHeight)
              addPart(block, start, boundary.offset, from, boundary.pos, included.fit, repeatedHeader)
              pending.push(...included.rest)
              start = boundary.offset
              from = boundary.pos
              advance(boundary.pos, boundary, block)
              repeatedHeader = Boolean(boundary.row && block.headerHeight)
            } else if (page!.parts.length) {
              advance(from)
              positions.set(block.pos, page!.index)
            } else {
              // A tall indivisible item remains readable, and preflight identifies its page.
              const extra = Math.max(0, page!.used + remainder + noteHeight(own.fit) - capacity + 2)
              page!.geometry.height += extra
              page!.geometry.heightMm += extra / 3.779527559
              y += extra
              page!.issue = 'Неразрывный блок выше печатной области. Уменьшите размер блока или выберите больший формат.'
              addPart(block, start, block.height, from, block.pos + block.node.nodeSize, own.fit, repeatedHeader)
              pending.push(...own.rest)
              needsSpacer = true
              done = true
            }
          }
        }
        addNotePages()
        root.style.setProperty('--section-tail', `${Math.max(0, y - lastEnd)}px`)

        function addPart(block: Block, start: number, end: number, from: number, to: number, notes: Note[], repeatedHeader: boolean) {
          page.parts.push({ block, start, end, from, to, y: page.used, repeatedHeader })
          if (block.heading && !start) block.heading.page = page.index
          page.notes.push(...notes)
          page.used += end - start
          lastEnd = page.y + bodyTop + page.used
        }
      }
      for (const { node, pos } of sections) for (const entry of nodeChildren(node, pos + 1)) {
        if (entry.node.type.name !== 'directoryBlock' || entry.node.attrs.kind !== 'toc') continue
        const root = editor.view.nodeDOM(entry.pos)
        if (root instanceof HTMLElement) renderDirectory(root, entry.node, headings, report)
      }
      for (const { root, index, spacer } of internalSpacers) root.querySelectorAll('.directory-entry')[index]?.before(spacerWidget(spacer))
    } finally {
      measure.element.remove()
      delete prose.dataset.measuring
      domObserver.start()
    }
    const decorationSet = DecorationSet.create(editor.state.doc, spacers.filter(spacer => spacer.height > 0).map(spacer => Decoration.widget(spacer.pos, () => spacerWidget(spacer), { side: -1, key: `${spacer.pos}:${spacer.height.toFixed(2)}:${Boolean(spacer.row)}:${Boolean(spacer.header)}`, ignoreSelection: true })))
    editor.view.dispatch(editor.state.tr.setMeta(paginationKey, decorationSet).setMeta('addToHistory', false))
    this.previous = { pages, headings, positions, width: maxWidth || 794, height: Math.max(0, y - pageGap), duration: performance.now() - began }
    return this.previous
  }
}

function takeNotes(notes: Note[], limit: number, height: (notes: Note[]) => number) {
  const fit: Note[] = []
  const rest: Note[] = []
  for (const note of notes) {
    if (rest.length) { rest.push(note); continue }
    if (height([...fit, note]) <= limit) { fit.push(note); continue }
    const characters = Array.from(note.text)
    let low = 0, high = characters.length
    while (low < high) {
      const count = Math.ceil((low + high) / 2)
      const probe = { ...note, text: `${characters.slice(0, count).join('')}…`, url: '' }
      if (height([...fit, probe]) <= limit) low = count
      else high = count - 1
    }
    if (!low && fit.length) { rest.push(note); continue }
    if (!characters.length || low >= characters.length && !note.url) { fit.push(note); continue }
    // The progress guarantee also covers an exceptionally narrow custom sheet.
    const head = Math.max(1, low)
    const before = characters.slice(0, head).join('')
    const space = before.lastIndexOf(' ')
    const split = space > before.length * 0.8 ? Array.from(before.slice(0, space)).length : head
    fit.push({ ...note, text: `${characters.slice(0, split).join('').trim()}…`, url: '' })
    rest.push({ ...note, text: characters.slice(split).join('').trimStart(), continued: true })
  }
  return { fit, rest }
}

export function backgroundCss(page: Page) {
  const bg = page.settings.background
  const modes: Record<string, string> = { cover: 'cover', contain: 'contain', stretch: '100% 100%', center: 'auto' }
  return { color: safeColor(bg.color, '#ffffff'), image: assetUrl(bg.asset), watermark: String(bg.watermark ?? ''), watermarkImage: assetUrl(bg.watermarkAsset), overlay: `background-size:${modes[bg.fit] ?? 'cover'};background-position:${numeric(bg.x, 50, 0, 100)}% ${numeric(bg.y, 50, 0, 100)}%;opacity:${numeric(bg.opacity, 1, 0, 1)}` }
}

export function pageAtPosition(layout: Layout, position: number, block?: number) {
  const byRange = layout.pages.find(page => page.parts.some(part => part.from <= position && position < part.to))
  return byRange?.index ?? (block == null ? undefined : layout.positions.get(block))
}

export function pageLabels(page: Page, total: number, title: string) {
  const settings = page.settings
  const cover = page.index === 0 && settings.hideCover
  const offset = settings.restartAtBody ? 1 : 0
  const number = String(Math.max(1, page.index + 1 - offset))
  const replace = (input: string) => String(input || '').replaceAll('{title}', title).replaceAll('{page}', number).replaceAll('{total}', String(Math.max(1, total - offset))).replaceAll('{date}', new Intl.DateTimeFormat('ru-RU').format(new Date()))
  return { header: cover ? '' : replace(settings.header), footer: cover ? '' : replace(settings.footer), number: cover ? '' : replace(settings.numbering), logo: cover ? '' : assetUrl(settings.headerLogo) }
}
