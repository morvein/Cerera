import { translateText as t } from './i18n'
import { StarterKit } from '@tiptap/starter-kit'
import { Editor, Extension, Node, getMarkRange } from '@tiptap/core'
import type { JSONContent } from '@tiptap/core'
import { TextStyleKit } from '@tiptap/extension-text-style'
import { TextAlign } from '@tiptap/extension-text-align'
import { Highlight } from '@tiptap/extension-highlight'
import { Subscript } from '@tiptap/extension-subscript'
import { Superscript } from '@tiptap/extension-superscript'
import { TableKit } from '@tiptap/extension-table'
import { Fragment, DOMSerializer } from '@tiptap/pm/model'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, NodeSelection, TextSelection } from '@tiptap/pm/state'
import { DecorationSet } from '@tiptap/pm/view'
import { assetUrl, cssFont, numeric, paragraph, safeColor, safeUrl, section } from './model'

const Document = Node.create({ name: 'doc', topNode: true, content: 'sheetSection+' })

const Section = Node.create({
  name: 'sheetSection', content: 'block+', defining: true,
  addAttributes: () => ({ id: { default: '' }, settings: { default: null, rendered: false } }),
  parseHTML: () => [{ tag: 'section[data-sheet-section]' }],
  renderHTML: ({ HTMLAttributes }) => ['section', { ...HTMLAttributes, class: 'sheet-section', 'data-sheet-section': '' }, 0],
})

const PageBreak = Node.create({
  name: 'pageBreak', group: 'block', atom: true, selectable: true,
  parseHTML: () => [{ tag: 'div[data-page-break]' }],
  renderHTML: () => ['div', { 'data-page-break': '', title: 'Ручной разрыв страницы' }],
})

const Footnote = Node.create({
  name: 'footnote', group: 'inline', inline: true, atom: true,
  addAttributes: () => ({
    id: { default: '', parseHTML: element => element.getAttribute('data-note-id'), rendered: false },
    text: { default: '', parseHTML: element => element.getAttribute('data-note-text'), rendered: false },
    url: { default: '', parseHTML: element => element.getAttribute('data-note-url'), rendered: false },
    source: { default: '', parseHTML: element => element.getAttribute('data-note-source'), rendered: false },
  }),
  parseHTML: () => [{ tag: 'sup[data-note-id]' }],
  renderHTML: ({ node }) => ['sup', { class: 'note-ref', 'data-note-id': node.attrs.id, 'data-note-text': node.attrs.text, 'data-note-url': safeUrl(node.attrs.url), 'data-note-source': node.attrs.source, contenteditable: 'false', title: 'Щелчок — редактировать сноску. Ctrl+щелчок — перейти к тексту.' }, '1'],
})

const ImageBlock = Node.create({
  name: 'imageBlock', group: 'block', atom: true, draggable: true,
  addAttributes: () => Object.fromEntries(Object.entries({
    id: '', asset: '', asset2: '', caption: '', caption2: '', name: '', name2: '', width: 88, height: 0, proportional: true,
    align: 'center', crop: false, rotation: 0, radius: 0, border: 0, opacity: 1, numbered: true,
  }).map(([key, value]) => [key, { default: value, rendered: false }])),
  parseHTML: () => [{ tag: 'figure[data-report-figure]', getAttrs: element => {
    try { return JSON.parse(element.getAttribute('data-report-figure') ?? '{}') } catch { return false }
  } }],
  renderHTML: ({ node }) => {
    const a = node.attrs
    const align = ['left', 'center', 'right'].includes(a.align) ? a.align : 'center'
    const position = align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center'
    const style = `--figure-width:${numeric(a.width, 88, 5, 100)}%;--figure-height:${numeric(a.height, 0, 0, 1500)}px;--figure-object:${a.crop ? 'cover' : a.proportional ? 'contain' : 'fill'};--figure-rotation:${numeric(a.rotation, 0, -360, 360)}deg;--figure-radius:${numeric(a.radius, 0, 0, 80)}px;--figure-border:${numeric(a.border, 0, 0, 12)}px;--figure-opacity:${numeric(a.opacity, 1, 0, 1)};--figure-align:${position};`
    const picture = (hash: string, caption: string, name: string, number: boolean): any => [
      'div', { class: 'figure-item' }, ['div', { class: `figure-media${a.height ? ' figure-fixed' : ''}${Math.abs(Number(a.rotation)) % 180 === 90 ? ' figure-quarter' : ''}` },
        ...(assetUrl(hash) ? [['img', { src: assetUrl(hash), alt: String(name ?? ''), draggable: 'false' }]] : [['span', { class: 'missing-image' }, 'Нет изображения']]),
        ['span', { class: 'image-resize', 'data-image-resize': '', 'aria-hidden': 'true' }]],
      ['div', { class: 'figure-caption' }, ...(number ? [['span', { class: 'figure-number' }, t('Рис. 1.')+' ']] : []), String(caption || '')],
    ]
    return ['figure', { class: 'report-figure', id: a.id ? `figure-${String(a.id).replace(/[^a-z0-9-]/gi, '')}` : undefined, style, 'data-report-figure': JSON.stringify(a), 'data-figure-numbered': a.numbered ? 'yes' : 'no' },
      ['div', { class: 'figure-pair' }, picture(a.asset, a.caption, a.name, a.numbered), ...(a.asset2 ? [picture(a.asset2, a.caption2, a.name2, false)] : [])]]
  },
})

const FigureRef = Node.create({
  name: 'figureRef', inline: true, group: 'inline', atom: true,
  addAttributes: () => ({ target: { default: '', rendered: false } }),
  renderHTML: ({ node }) => ['a', { class: 'figure-ref', href: `#figure-${String(node.attrs.target).replace(/[^a-z0-9-]/gi, '')}`, 'data-figure-ref': String(node.attrs.target), contenteditable: 'false' }, t('Рисунок')],
})

const InlineImage = Node.create({
  name: 'inlineImage', group: 'inline', inline: true, atom: true,
  addAttributes: () => ({ asset: { default: '', rendered: false }, width: { default: 100, rendered: false }, name: { default: '', rendered: false } }),
  parseHTML: () => [{ tag: 'img[data-inline-asset]', getAttrs: element => ({ asset: element.getAttribute('data-inline-asset'), width: element.getAttribute('data-width'), name: element.getAttribute('alt') }) }],
  renderHTML: ({ node }) => ['img', { class: 'inline-figure', src: assetUrl(node.attrs.asset), alt: node.attrs.name, 'data-inline-asset': node.attrs.asset, 'data-width': node.attrs.width, width: numeric(node.attrs.width, 100, 8, 1000) }],
})

export const analyticalLabels: Record<string, string> = { evidence: 'Доказательство', finding: 'Вывод', timeline: 'Событие', entity: 'Объект', analyst: 'Заметка аналитика', source: 'Примечание об источнике' }

const Analysis = Node.create({
  name: 'analysisBlock', group: 'block', content: 'paragraph+', defining: true,
  addAttributes: () => ({ kind: { default: 'finding', parseHTML: element => element.getAttribute('data-analysis'), rendered: false }, label: { default: '', parseHTML: element => element.getAttribute('data-label'), rendered: false }, source: { default: '', parseHTML: element => element.getAttribute('data-source'), rendered: false }, asset: { default: '', parseHTML: element => element.getAttribute('data-asset'), rendered: false } }),
  parseHTML: () => [{ tag: 'aside[data-analysis]', contentElement: '.analysis-text' }],
  renderHTML: ({ node }) => {
    const { kind, label, source, asset } = node.attrs
    return ['aside', { class: 'analysis-block', 'data-analysis': kind, 'data-label': label, 'data-source': source, 'data-asset': asset },
      ['div', { class: 'analysis-name', contenteditable: 'false' }, `${t(analyticalLabels[kind] ?? 'Заметка')}${label ? ` · ${label}` : ''}`],
      ...(assetUrl(asset) ? [['img', { class: 'analysis-image', src: assetUrl(asset), alt: 'Иллюстрация', contenteditable: 'false' }]] : []),
      ['div', { class: 'analysis-text' }, 0]]
  },
})

const Directory = Node.create({
  name: 'directoryBlock', group: 'block', atom: true, selectable: true,
  addAttributes: () => ({ kind: { default: 'toc', rendered: false }, title: { default: '', rendered: false }, depth: { default: 4, rendered: false }, dots: { default: true, rendered: false } }),
  renderHTML: ({ node }) => ['div', { class: 'directory-block', 'data-directory': node.attrs.kind, contenteditable: 'false' }, node.attrs.title || t(node.attrs.kind === 'toc' ? 'Оглавление' : 'Источники')],
  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement('div')
      dom.className = 'directory-block'
      dom.dataset.directory = node.attrs.kind
      dom.contentEditable = 'false'
      return { dom, update: next => next.eq(node), ignoreMutation: () => true }
    }
  },
})

const FlowAttributes = Extension.create({
  name: 'flowAttributes',
  addGlobalAttributes: () => [
    {
      types: ['paragraph', 'heading', 'blockquote', 'bulletList', 'orderedList', 'table', 'imageBlock', 'analysisBlock', 'directoryBlock', 'horizontalRule', 'codeBlock'],
      attributes: {
        keepTogether: { default: null, parseHTML: el => el.hasAttribute('data-keep-together') ? el.dataset.keepTogether === 'true' : null, renderHTML: a => a.keepTogether === null ? {} : { 'data-keep-together': String(a.keepTogether) } },
        keepNext: { default: null, parseHTML: el => el.hasAttribute('data-keep-next') ? el.dataset.keepNext === 'true' : null, renderHTML: a => a.keepNext === null ? {} : { 'data-keep-next': String(a.keepNext) } },
      },
    },
    {
      types: ['paragraph', 'heading', 'blockquote'],
      attributes: {
        styleId: { default: '', parseHTML: el => el.dataset.styleId, renderHTML: a => typeof a.styleId === 'string' && /^[a-z0-9-]+$/.test(a.styleId) ? { 'data-style-id': a.styleId } : {} },
        line: property('--block-line', '', 0.8, 4), before: property('--block-before', 'pt', 0, 150), after: property('--block-after', 'pt', 0, 150),
        indent: property('text-indent', 'mm', -10, 90), left: property('padding-inline-start', 'mm', 0, 100), right: property('padding-inline-end', 'mm', 0, 100),
      },
    },
    {
      types: ['textStyle'], attributes: {
        letterSpacing: property('letter-spacing', 'pt', -5, 20),
      },
    },
    {
      types: ['blockquote', 'horizontalRule'], attributes: {
        lineColor: { default: null, parseHTML: el => el.style.getPropertyValue('--rule-color') || null, renderHTML: a => a.lineColor ? { style: `--rule-color:${safeColor(a.lineColor)}` } : {} },
        thickness: property('--rule-thickness', 'px', 1, 16), ruleWidth: property('--rule-width', '%', 5, 100),
        ruleKind: { default: 'solid', renderHTML: a => ({ style: `--rule-kind:${['dashed', 'double'].includes(a.ruleKind) ? a.ruleKind : 'solid'}` }) },
        ruleAlign: { default: 'left', renderHTML: a => ({ style: a.ruleAlign === 'center' ? 'margin-inline:auto' : a.ruleAlign === 'right' ? 'margin-inline-start:auto' : '' }) },
        verticalRule: { default: false, parseHTML: el => el.hasAttribute('data-vertical-rule'), renderHTML: a => a.verticalRule ? { 'data-vertical-rule': '', style: `--rule-position:${a.ruleAlign === 'center' ? '50%' : a.ruleAlign === 'right' ? 'calc(100% - 2px)' : '0'}` } : {} },
        ruleHeight: property('--rule-height', 'px', 10, 400),
        quoteSource: { default: '', rendered: false },
        quoteFont: { default: '', renderHTML: a => a.quoteFont ? { style: `--quote-font:${cssFont(a.quoteFont)}` } : {} },
        quoteSize: property('--quote-size', 'pt', 6, 96),
        quoteColor: { default: '', renderHTML: a => a.quoteColor ? { style: `--quote-color:${safeColor(a.quoteColor)}` } : {} },
        quoteItalic: { default: true, renderHTML: a => ({ style: `--quote-style:${a.quoteItalic ? 'italic' : 'normal'}` }) },
      },
    },
    {
      types: ['tableCell', 'tableHeader'], attributes: {
        background: { default: '', parseHTML: el => el.style.backgroundColor, renderHTML: a => a.background ? { style: `background-color:${safeColor(a.background, '#f1f2f4')}` } : {} },
      },
    },
  ],
})

function property(css: string, unit: string, min: number, max: number) {
  return { default: null, parseHTML: (element: HTMLElement) => parseFloat(element.style.getPropertyValue(css)) || null,
    renderHTML: (attrs: Record<string, unknown>) => {
      const key = ({ '--block-line': 'line', '--block-before': 'before', '--block-after': 'after', 'text-indent': 'indent', 'padding-inline-start': 'left', 'padding-inline-end': 'right', 'letter-spacing': 'letterSpacing', '--rule-thickness': 'thickness', '--rule-width': 'ruleWidth', '--rule-height': 'ruleHeight', '--quote-size': 'quoteSize' } as Record<string, string>)[css]
      return attrs[key] == null ? {} : { style: `${css}:${numeric(attrs[key], min, min, max)}${unit}` }
    } }
}

export const paginationKey = new PluginKey<DecorationSet>('pagination')
const PageWidgets = Extension.create({
  name: 'pageWidgets',
  addProseMirrorPlugins: () => [new Plugin({
    key: paginationKey,
    state: { init: () => DecorationSet.empty, apply: (tr, previous) => tr.getMeta(paginationKey) ?? previous.map(tr.mapping, tr.doc) },
    props: { decorations: state => paginationKey.getState(state) },
  })],
})

const pastedTags = new Set('P DIV SECTION ARTICLE SPAN H1 H2 H3 H4 H5 H6 B STRONG I EM U S DEL STRIKE SUB SUP A BR HR BLOCKQUOTE OL UL LI TABLE TBODY THEAD TFOOT TR TD TH CODE PRE'.split(' '))
const allowedStyle = new Set('font-family font-size font-weight font-style text-align text-decoration text-indent letter-spacing line-height color background-color'.split(' '))

function sanitizePaste(html: string) {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  for (const element of Array.from(doc.body.querySelectorAll('*'))) {
    if (!pastedTags.has(element.tagName)) {
      if (['SCRIPT', 'STYLE', 'SVG', 'IFRAME', 'OBJECT', 'IMG', 'LINK', 'META', 'TEMPLATE'].includes(element.tagName)) element.remove()
      else element.replaceWith(...Array.from(element.childNodes))
      continue
    }
    for (const attr of Array.from(element.attributes)) {
      if (attr.name === 'style' && element instanceof HTMLElement) {
        for (const name of Array.from(element.style)) if (!allowedStyle.has(name) || /url\(|var\(|expression\(/i.test(element.style.getPropertyValue(name))) element.style.removeProperty(name)
      } else if (attr.name === 'href' && element.tagName === 'A' && safeUrl(attr.value)) element.setAttribute('href', safeUrl(attr.value))
      else if (!['colspan', 'rowspan', 'start'].includes(attr.name)) element.removeAttribute(attr.name)
    }
  }
  return doc.body.innerHTML
}

export function createEditor(element: HTMLElement, content: JSONContent, callbacks: { update: () => void; selection: () => void; pasteImage: (file: File, position?: number) => void; dropTextBlock: (event: DragEvent, moved: boolean) => boolean }) {
  return new Editor({
    element, content, injectCSS: false, autofocus: false,
    extensions: [
      Document, Section, StarterKit.configure({ document: false, trailingNode: false, heading: { levels: [1, 2, 3, 4] }, link: { openOnClick: false, autolink: false, linkOnPaste: false, isAllowedUri: value => Boolean(safeUrl(value)) } }),
      TextStyleKit, TextAlign.configure({ types: ['heading', 'paragraph'] }), Highlight.configure({ multicolor: true }), Subscript, Superscript,
      TableKit.configure({ table: { resizable: true, cellMinWidth: 32, allowTableNodeSelection: true } }),
      PageBreak, Footnote, ImageBlock, InlineImage, FigureRef, Analysis, Directory, FlowAttributes, PageWidgets,
    ],
    editorProps: {
      attributes: { class: 'report-prose', 'aria-label': t('Текст отчёта'), spellcheck: 'true' },
      transformPastedHTML: sanitizePaste,
      handleDOMEvents: {
        dragstart: (view, event) => {
          const link = event.target instanceof Element && event.target.closest('a[href]:not([contenteditable=false])')
          if (link) {
            const position = view.state.doc.resolve(view.posAtDOM(link, 0))
            const range = getMarkRange(position, view.state.schema.marks.link)
            const { empty, from, to } = view.state.selection
            if (range && (empty || from >= range.to || to <= range.from)) view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, range.from, range.to)))
          }
          return false
        },
      },
      handlePaste: (_view, event) => {
        const image = Array.from(event.clipboardData?.files ?? []).find(file => file.type.startsWith('image/'))
        if (!image) return false
        callbacks.pasteImage(image)
        return true
      },
      handleDrop: (view, event, _slice, moved) => {
        if (callbacks.dropTextBlock(event, moved)) return true
        if (moved) return false
        const images = Array.from(event.dataTransfer?.files ?? []).filter(file => file.type.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg)$/i.test(file.name))
        if (!images.length) return false
        callbacks.pasteImage(images[0], view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos)
        return true
      },
    },
    onUpdate: callbacks.update, onSelectionUpdate: callbacks.selection,
  })
}

export function dropAlignedBlock(editor: Editor, node: PMNode, from: number, target: number, left: number, moved: boolean) {
  const view = editor.view
  if (view.state.doc.nodeAt(from) !== node || target > view.state.doc.content.size) return false
  const end = from + node.nodeSize
  const leftAttribute = left === 0 && node.attrs.left === null ? null : left
  const tr = view.state.tr
  let insertion = from
  if (moved && target >= from && target <= end) {
    if (node.attrs.left === leftAttribute) return true
    tr.setNodeMarkup(from, undefined, { ...node.attrs, left: leftAttribute })
  } else {
    if (moved) tr.delete(from, end)
    insertion = tr.mapping.map(target)
    const place = tr.doc.resolve(insertion)
    if (place.parent.type.name !== 'sheetSection' || !place.parent.canReplaceWith(place.index(), place.index(), node.type)) return false
    tr.insert(insertion, node.type.create({ ...node.attrs, left: leftAttribute }, node.content, node.marks))
  }
  view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, insertion)).setMeta('uiEvent','drop').scrollIntoView())
  view.focus()
  return true
}

export function blockAt(editor: Editor) {
  const sel = editor.state.selection
  if (sel instanceof NodeSelection && sel.node.type.name !== 'sheetSection') return { pos: sel.from, node: sel.node }
  const { $from } = sel
  return $from.depth >= 2 ? { pos: $from.before(2), node: $from.node(2) } : null
}

export function sectionAt(editor: Editor) {
  const { $from } = editor.state.selection
  return $from.depth >= 1 ? { pos: $from.before(1), node: $from.node(1) } : null
}

export function updateNode(editor: Editor, pos: number, attrs: Record<string, unknown>) {
  const node = editor.state.doc.nodeAt(pos)
  if (!node) return
  const transaction = editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs })
  if (editor.state.selection instanceof NodeSelection) transaction.setSelection(NodeSelection.create(transaction.doc, pos))
  editor.view.dispatch(transaction)
}

export function selectPosition(editor: Editor, pos: number, asNode = false) {
  const documentNode = editor.state.doc
  if (pos < 0 || pos > documentNode.content.size) return
  const selected = asNode && documentNode.nodeAt(pos) ? NodeSelection.create(documentNode, pos) : TextSelection.near(documentNode.resolve(pos), 1)
  editor.view.dispatch(editor.state.tr.setSelection(selected))
}

export function insertSection(editor: Editor) {
  const active = sectionAt(editor)
  const block = blockAt(editor)
  if (!active || !block) return
  const schema = editor.schema
  const boundary = block.pos + block.node.nodeSize - active.pos - 1
  const previous = active.node.copy(active.node.content.cut(0, boundary))
  const remaining = active.node.content.cut(boundary)
  const next = schema.nodes.sheetSection.create({ id: crypto.randomUUID(), settings: null }, remaining.childCount ? remaining : Fragment.from(schema.nodeFromJSON(paragraph())))
  const transaction = editor.state.tr.replaceWith(active.pos, active.pos + active.node.nodeSize, Fragment.fromArray([previous, next]))
  editor.view.dispatch(transaction.setSelection(TextSelection.near(transaction.doc.resolve(active.pos + previous.nodeSize + 1))))
}

export function cleanDocument(editor: Editor, input: JSONContent) {
  const schema = editor.schema
  const nodes = new Set(Object.keys(schema.nodes))
  function clean(node: JSONContent): JSONContent | null {
    if (!node?.type || !nodes.has(node.type)) return null
    const attrs = { ...node.attrs }
    return { ...node, attrs, content: node.content?.map(clean).filter((item): item is JSONContent => item !== null),
      marks: node.marks?.filter(mark => mark.type && schema.marks[mark.type] && (mark.type !== 'link' || safeUrl(mark.attrs?.href))).map(mark => {
        const a = { ...mark.attrs }
        if (mark.type === 'textStyle') {
          if (a.fontFamily) a.fontFamily = String(a.fontFamily).replace(/[^\p{L}\p{N} _.-]/gu, '')
          if (a.fontSize) a.fontSize = `${numeric(parseFloat(a.fontSize), 11, 4, 144)}pt`
          for (const key of ['color', 'backgroundColor']) if (a[key]) a[key] = safeColor(a[key])
        }
        if (mark.type === 'highlight') a.color = safeColor(a.color, '#f6e7a0')
        if (mark.type === 'link') return { type: 'link', attrs: { href: safeUrl(a.href) } }
        return { ...mark, attrs: a }
      }),
    }
  }
  const result = clean(input) ?? { type: 'doc', content: [section()] }
  const documentNode = schema.nodeFromJSON(result)
  documentNode.check()
  return documentNode
}

export function serializedNode(editor: Editor, node: PMNode) {
  const element = DOMSerializer.fromSchema(editor.schema).serializeNode(node)
  if (!(element instanceof HTMLElement)) throw new Error('Не удалось подготовить блок.')
  return element
}
