<script lang="ts">
  // Localized interface
  import { translator as t } from './i18n';
  import { language, setLanguage, loadLanguage } from './i18n';

  import { onMount, tick } from 'svelte'
  import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, BookOpen, Check, ChevronDown, CircleAlert, Copy, FileDown, FilePlus2, FileText, FolderOpen, GripVertical, LayoutPanelLeft, ListTree, Maximize, PanelLeft, Plus, Search, Settings2, X } from '@lucide/svelte'
  import type { Editor, JSONContent } from '@tiptap/core'
  import { NodeSelection, TextSelection } from '@tiptap/pm/state'
  import { api } from './desktop'
  import type { Listing, Template } from './desktop'
  import { analyticalLabels, blockAt, cleanDocument, createEditor, dropAlignedBlock, insertSection, sectionAt, selectPosition, updateNode } from './editor'
  import { assetUrl, defaultBackground, defaultExport, formats, newReport, normalizeReport, numeric, paperStyles, paragraph, parsePageRange, pxPerMm, reportTemplates, safeUrl, sourceTypes, systemFonts } from './model'
  import type { Background, ExportSettings, PageSettings, Report, Source, Style } from './model'
  import { blankLayout, pageAtPosition, Paginator } from './pagination'
  import type { Layout, Page } from './pagination'
  import { paperOver, paperUnder, preflight, printHtml, renderPage, stylesheet } from './render'
  import { insertions } from './toolbar'
  import { alignmentGuide, isAlignableText } from './alignment'
  import type { AlignmentGuide, TextDrag } from './alignment'
  import Toolbar from './Toolbar.svelte'
  import Inspector from './Inspector.svelte'
  import Dialog from './Dialog.svelte'

  type Tab = 'page' | 'block' | 'styles' | 'sources'
  type Scope = 'all' | 'current' | 'selected' | 'section' | 'body'
  type Sidebar = 'library' | 'outline' | 'pages'
  type Modal = 'new' | 'rename' | 'delete' | 'link' | 'footnote' | 'table' | 'source' | 'style' | 'search' | 'export' | 'goto' | 'template' | 'figure'
  type AssetTarget = 'image' | 'inlineImage' | 'comparison' | 'comparison-second' | 'background' | 'watermark' | 'logo' | 'analysis-image' | 'source-image' | 'font-import'
  type LocalFonts = { queryLocalFonts?: () => Promise<{ family: string }[]> }
  let defaultTitle = $derived($t('Новый отчёт'))
  const blank = () => newReport($t(defaultTitle))
  const paginator = new Paginator()
  const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T
  let report = $state<Report>(blank())
  let catalog = $state<Listing[]>([])
  let templates = $state<Template[]>([])
  let editor = $state.raw<Editor>()
  let layout = $state.raw<Layout>(blankLayout)
  let revision = $state(0)
  let libraryQuery = $state('')
  let left = $state(true)
  let side = $state<Sidebar>('library')
  let right = $state(false)
  let tab = $state<Tab>('page')
  let scope = $state<Scope>('all')
  const systemTheme = window.matchMedia('(prefers-color-scheme: dark)')
  let systemDark = $state(systemTheme.matches)
  let theme = $state<'system' | 'light' | 'dark'>('system')
  let dark = $derived(theme === 'system' ? systemDark : theme === 'dark')
  let focus = $state(false)
  let draft = $state(false)
  let spellcheck = $state(true)
  let current = $state(0)
  let caretPage = $state(0)
  let selected = $state<number[]>([])
  let zoomChoice = $state('fit-width')
  let viewportWidth = $state(1040)
  let viewportHeight = $state(690)
  let zoom = $derived.by(() => {
    const fit = (viewportWidth - 78) / Math.max(layout.width, 1)
    if (zoomChoice === 'fit-width') return Math.max(.2, Math.min(1, fit))
    if (zoomChoice === 'fit-page') return Math.max(.2, Math.min(1, fit, (viewportHeight - 65) / (layout.pages[current]?.geometry.height ?? 1123)))
    return Number(zoomChoice) / 100
  })
  let favorites = $state<string[]>([])
  let favoriteStyles = $state<string[]>([])
  let recentColors = $state<string[]>([])
  let installed = $state<string[]>([])
  let fonts = $derived([...new Set([...systemFonts, ...installed, ...report.fonts.map(font => font.name)])].sort((a, b) => a.localeCompare(b)))
  let issue = $state<{ page?: number; text: string }[]>([])
  let status = $state<'draft' | 'unsaved' | 'saving' | 'saved' | 'failed'>('draft')
  let counts = $state({ words: 0, chars: 0 })
  let modal = $state<Modal | null>(null)
  let form = $state<Record<string, string>>({})
  let formError = $state('')
  let message = $state('')
  let exportSetup = $state<ExportSettings>(plain(defaultExport))
  let exportBusy = $state(false)
  let slash = $state<{ start: number; label: string; x: number; y: number; active: number } | null>(null)
  let slashItems = $derived(slash ? insertions.filter(item => `${$t(item.label)} ${item.label} ${item.key}`.toLocaleLowerCase().includes(slash!.label.toLocaleLowerCase())) : [])
  let assetTarget: AssetTarget = 'image'
  let pendingComparison: { hash: string; name: string; reportId: string } | undefined
  let copiedFormat: { marks: { type: string; attrs: Record<string, unknown> }[]; attrs?: Record<string, unknown> } | undefined
  let assetInput: HTMLInputElement
  let host: HTMLDivElement
  let paperStack: HTMLDivElement
  let viewport = $state<HTMLDivElement>()
  let under: HTMLDivElement
  let over: HTMLDivElement
  let layoutTime = 0, toastTime = 0, saveTime = 0, cursorTime = 0, searchTime = 0
  let generation = 0, persisted = 0
  let saving: Promise<void> = Promise.resolve()
  let switching = false
  let dragHandle = $state.raw<{ pos: number; x: number; y: number } | null>(null)
  let guide = $state.raw<AlignmentGuide | null>(null)
  let guidePage = $derived(guide && layout.pages[guide.index])
  let dragging = false
  let textDrag = $state.raw<TextDrag | null>(null)

  const modalTitles: Record<Modal, string> = { new: 'Новый отчёт', rename: 'Свойства отчёта', delete: 'Удалить отчёт?', link: 'Гиперссылка', footnote: 'Подстрочная сноска', table: 'Вставить таблицу', source: 'Источник', style: 'Стиль документа', search: 'Поиск и замена', export: 'Экспорт PDF', goto: 'Перейти к странице', template: 'Сохранить шаблон', figure: 'Ссылка на рисунок' }
  const statusLabels = { draft: 'Черновик', unsaved: 'Есть изменения', saved: 'Сохранено', saving: 'Сохраняется…', failed: 'Ошибка записи' }

  let visiblePage = $derived(layout.pages[current])
  let inspectorPage = $derived.by(() => {
    void revision
    if (scope === 'section' && editor) return { ...report.page, ...sectionAt(editor)?.node.attrs.settings } as PageSettings
    if (scope === 'all') return report.page
    if (scope === 'body') return { ...report.page, background: report.bodyBackground ?? report.page.background }
    return visiblePage?.settings ?? report.page
  })
  let folders = $derived([...new Set(catalog.map(item => item.folder))].sort((a, b) => a.localeCompare(b)))
  let importAccept = $state('image/png,image/jpeg,image/webp,image/gif,image/svg+xml,.png,.jpg,.jpeg,.webp,.gif,.svg')

  function notify(text: string) {
    message = text
    clearTimeout(toastTime)
    toastTime = window.setTimeout(() => message = '', 4200)
  }
  function errorText(error: unknown) { return (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': Error: /, '') }
  const run = (work: () => Promise<unknown>) => void work().catch(error => notify(errorText(error)))

  async function refreshCatalog() {
    const query = libraryQuery
    if (api) {
      const list = await api.list(query)
      if (query === libraryQuery) catalog = list
    }
  }

  function textCounts() {
    const content = editor?.getText({ blockSeparator: '\n' }) ?? ''
    counts = { words: content.match(/[\p{L}\p{N}]+(?:[’'-][\p{L}\p{N}]+)*/gu)?.length ?? 0, chars: [...content].length }
  }

  function selectionChanged() {
    revision++
    if (!editor) return
    const active = blockAt(editor)
    if (active) caretPage = pageAtPosition(layout, editor.state.selection.from, active.pos) ?? current
    if (status !== 'draft' && !switching) {
      clearTimeout(cursorTime)
      cursorTime = window.setTimeout(() => {
        if (!editor || report.cursor === editor.state.selection.from) return
        report.cursor = editor.state.selection.from
        markChanged(false)
      }, 660)
    }
    updateSlash()
  }

  function updateSlash() {
    if (!editor || !editor.isFocused || modal || !editor.state.selection.empty) { slash = null; return }
    const selectionStart = editor.state.selection.$from
    if (!selectionStart.parent.isTextblock) { slash = null; return }
    const before = selectionStart.parent.textBetween(0, selectionStart.parentOffset, '', '\ufffc')
    const match = /^\/([\p{L}\p{N} -]{0,30})$/u.exec(before)
    if (!match) { slash = null; return }
    const rect = editor.view.coordsAtPos(selectionStart.pos)
    slash = { start: selectionStart.start(), label: match[1], x: Math.min(rect.left, window.innerWidth - 266), y: Math.min(rect.bottom + 5, window.innerHeight - 245), active: slash?.label === match[1] ? slash.active : 0 }
  }

  function loadEditor(content: JSONContent) {
    const parsed = editor ? cleanDocument(editor, content).toJSON() as JSONContent : content
    editor?.destroy()
    host.replaceChildren()
    editor = createEditor(host, parsed, {
      update: () => { if (!switching) markChanged() },
      selection: selectionChanged,
      pasteImage: (file, position) => run(() => addFile(file, 'image', position)),
      dropTextBlock,
    })
    editor.view.dom.setAttribute('spellcheck', String(spellcheck))
  }

  async function installReport(input: Report, state: typeof status = 'saved', pageNumber?: number) {
    const normalized = normalizeReport(plain(input))
    clearTimeout(saveTime); clearTimeout(cursorTime); clearTimeout(layoutTime)
    // Validate before replacing the open report, so an invalid import leaves the current editor usable.
    if (editor) cleanDocument(editor, normalized.doc)
    switching = true
    try {
      report = normalized
      loadEditor(normalized.doc)
      generation = persisted = 0
      status = state
      current = caretPage = 0
      selected = []
      endDrag()
      dragHandle = null
      issue = []
      slash = null
      paginator.invalidate()
      await tick()
      selectPosition(editor!, Math.min(Math.max(1, report.cursor), editor!.state.doc.content.size - 1))
      refreshLayout()
      textCounts()
      goTo(pageNumber ?? caretPage)
    } finally { switching = false }
  }

  function scheduleLayout(delay = 85) {
    clearTimeout(layoutTime)
    layoutTime = window.setTimeout(() => { if (!exportBusy) refreshLayout() }, delay)
  }

  function refreshLayout(override?: Partial<PageSettings>) {
    if (!editor || !host || !under || !over) return layout
    const root = editor.view.dom
    const actualZoom = root.offsetWidth ? root.getBoundingClientRect().width / root.offsetWidth : zoom
    layout = paginator.layout(editor, report, actualZoom || 1, override)
    under.replaceChildren(...layout.pages.map(page => paperUnder(page)))
    over.replaceChildren(...layout.pages.map(page => paperOver(page, layout.pages.length, report.title, defaultExport, note => {
      selectPosition(editor!, note.pos, true)
      editor?.commands.focus()
      editor?.view.nodeDOM(note.pos)?.parentElement?.scrollIntoView({ block: 'center' })
    })))
    current = Math.min(current, Math.max(0, layout.pages.length - 1))
    selected = selected.filter(index => index < layout.pages.length)
    const block = blockAt(editor)
    caretPage = pageAtPosition(layout, editor.state.selection.from, block?.pos) ?? 0
    return layout
  }

  function markChanged(reflow = true) {
    generation++
    status = 'unsaved'
    clearTimeout(saveTime)
    saveTime = window.setTimeout(() => { run(() => saveNow()) }, 620)
    if (reflow) { scheduleLayout(); textCounts() }
  }

  async function saveNow(force = false) {
    clearTimeout(saveTime)
    if (!editor || !api) return saving
    const cursorChanged = status !== 'draft' && report.cursor !== editor.state.selection.from
    if (!force && generation === persisted && !cursorChanged) return saving
    if (force && status === 'draft') generation++
    const activeId = report.id
    const snapshot = plain({ ...report, doc: editor.getJSON(), cursor: editor.state.selection.from })
    const savedGeneration = generation
    status = 'saving'
    const operation = saving.catch(() => {}).then(async () => {
      if (report.id !== activeId) return
      // A queued snapshot follows earlier saves of this same open document.
      // External edits still fail the store's timestamp check instead of being overwritten.
      snapshot.updated = report.updated
      report.updated = await api.save(snapshot)
      persisted = savedGeneration
      report.doc = snapshot.doc
      report.cursor = snapshot.cursor
      status = generation === persisted ? 'saved' : 'unsaved'
      await refreshCatalog()
    }).catch(error => { status = 'failed'; throw error })
    saving = operation
    return operation
  }

  async function switchReport(next: Report, state: typeof status = 'saved', page?: number) {
    await saveNow()
    await installReport(next, state, page)
  }

  async function pickReport(id: string, page?: number) {
    if (id === report.id) { if (page != null) goTo(page); return }
    const next = await api.load(id)
    if (next) await switchReport(next, 'saved', page)
  }

  async function recoverReport() {
    await saving.catch(() => {})
    const latest = await api.load(report.id)
    if (!latest || !editor) return
    const copy = plain({ ...report, id: crypto.randomUUID(), title: `${report.title.slice(0, 220)} (локальная копия)`, doc: editor.getJSON() })
    copy.updated = await api.save(copy)
    await installReport(latest, 'saved')
    await refreshCatalog()
  }

  function navigatePage() {
    if (!viewport || !layout.pages.length) return
    const at = viewport.scrollTop / zoom + Math.min(105, viewport.clientHeight / zoom / 3)
    current = Math.max(0, layout.pages.findLastIndex(page => page.y <= at))
  }

  function goTo(index: number) {
    if (!viewport || !layout.pages[index]) return
    current = index
    viewport.scrollTo({ top: Math.max(0, layout.pages[index].y * zoom), behavior: 'instant' })
  }

  function selectedPage(index: number, extend: boolean) {
    if (extend) selected = selected.includes(index) ? selected.filter(value => value !== index) : [...selected, index].sort((a, b) => a - b)
    goTo(index)
  }

  function thumbnail(node: HTMLElement, props: { page: Page; layout: Layout; report: Report }) {
    let data = props, visible = false
    function paint() {
      if (!visible) { node.replaceChildren(); return }
      const page = renderPage(data.page, data.layout, data.report, defaultExport, true)
      page.style.transform = `scale(${108 / data.page.geometry.width})`
      node.replaceChildren(page)
    }
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; paint() }, { rootMargin: '180px' })
    observer.observe(node)
    return { update(value: typeof props) { data = value; paint() }, destroy() { observer.disconnect() } }
  }

  function applyStyle(id: string) {
    if (!editor) return
    const chain = editor.chain().focus()
    if (id === 'quote') { if (!editor.isActive('blockquote')) chain.setBlockquote().run(); return }
    const withoutQuote = editor.isActive('blockquote') ? chain.unsetBlockquote() : chain
    if (id === 'title' || /^h[1-4]$/.test(id)) withoutQuote.setHeading({ level: (id === 'title' ? 1 : Number(id[1])) as 1 | 2 | 3 | 4 }).updateAttributes('heading', { styleId: id }).run()
    else withoutQuote.setParagraph().updateAttributes('paragraph', { styleId: id }).run()
  }

  function changePage(change: Partial<PageSettings>) {
    if (scope === 'section' && editor) {
      const target = layout.pages[current]?.section
      let selectedSection = sectionAt(editor)
      editor.state.doc.forEach((node, pos) => { if (target && node.attrs.id === target) selectedSection = { node, pos } })
      if (selectedSection) updateNode(editor, selectedSection.pos, { settings: { ...selectedSection.node.attrs.settings, ...plain(change) } })
    } else { report.page = { ...report.page, ...plain(change) }; markChanged() }
  }

  function changeBackground(change: Partial<Background>) {
    if (!editor) return
    if (scope === 'section') { changePage({ background: { ...plain(visiblePage?.settings.background ?? report.page.background), ...change } }); return }
    if (scope === 'all') {
      report.page.background = { ...report.page.background, ...change }
      report.pageBackgrounds = {}; report.bodyBackground = undefined
      const tr = editor.state.tr
      editor.state.doc.forEach((node, pos) => {
        if (!node.attrs.settings?.background) return
        const { background: _background, ...settings } = node.attrs.settings
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, settings })
      })
      if (tr.docChanged) editor.view.dispatch(tr)
    } else if (scope === 'body') {
      report.bodyBackground = { ...(report.bodyBackground ?? report.page.background), ...change }
      for (const page of Object.keys(report.pageBackgrounds)) if (Number(page) > 1) delete report.pageBackgrounds[page]
    } else {
      const pages = scope === 'selected' ? selected : [current]
      if (!pages.length) { notify('Отметьте страницы на панели миниатюр.'); return }
      for (const index of pages) report.pageBackgrounds[String(index + 1)] = { ...plain(layout.pages[index]?.settings.background ?? defaultBackground), ...change }
    }
    markChanged()
  }

  function changeBlock(change: Record<string, unknown>) {
    const block = editor && blockAt(editor)
    if (editor && block) updateNode(editor, block.pos, change)
  }

  function insertBlock(node: JSONContent) {
    if (!editor) return
    const active = blockAt(editor)
    const section = sectionAt(editor)
    const last = active && section && active.pos + active.node.nodeSize === section.pos + section.node.nodeSize - 1
    const content = last && ['imageBlock','pageBreak','directoryBlock'].includes(node.type ?? '') ? [node, paragraph()] : node
    if (!active || active.node.isTextblock && !active.node.textContent && !active.node.childCount) {
      editor.chain().focus().insertContent(content).run()
      return
    }
    const end = active.pos + active.node.nodeSize
    editor.chain().focus().insertContentAt(end, content).run()
  }

  function insert(name: string) {
    if (!editor) return
    if (name === 'text') applyStyle('body')
    else if (name === 'figure-reference') action('figure-reference')
    else if (name === 'heading') applyStyle('h2')
    else if (name === 'quote') { editor.chain().focus().toggleBlockquote().run(); }
    else if (name === 'image' || name === 'inlineImage' || name === 'comparison') chooseAsset(name)
    else if (name === 'footnote') openNote()
    else if (name === 'table') openModal('table', { rows: '3', columns: '3', header: 'yes' })
    else if (name === 'divider') editor.chain().focus().setHorizontalRule().run()
    else if (name === 'vertical-line') insertBlock({ type:'horizontalRule', attrs:{ verticalRule:true } })
    else if (name === 'section') { insertSection(editor); editor.commands.focus() }
    else if (name === 'pageBreak') {
      const selectionStart = editor.state.selection.$from
      const block = blockAt(editor)
      const chain = editor.chain().focus()
      if (block?.node.isTextblock && selectionStart.parentOffset > 0 && selectionStart.parentOffset < selectionStart.parent.content.size) chain.splitBlock().insertContent({ type: 'pageBreak' }).run()
      else if (block?.node.isTextblock && !selectionStart.parentOffset) chain.insertContentAt(block.pos, { type: 'pageBreak' }).run()
      else insertBlock({ type: 'pageBreak' })
    } else if (name === 'toc' || name === 'sources') insertBlock({ type: 'directoryBlock', attrs: { kind: name } })
    else if (name in analyticalLabels) insertBlock({ type: 'analysisBlock', attrs: { kind: name }, content: [paragraph()] })
  }

  function chooseAsset(target: AssetTarget) {
    assetTarget = target
    importAccept = target === 'font-import' ? '.ttf,.otf' : target === 'background' ? '.png,.jpg,.jpeg,.webp' : '.png,.jpg,.jpeg,.webp,.gif,.svg'
    void tick().then(() => assetInput.click())
  }

  async function addFile(file: File, target: AssetTarget, position?: number) {
    if (!editor) return
    if (file.size > 32 * 1024 * 1024) throw new Error('Файл превышает 32 МБ.')
    const id = report.id
    const at = position ?? editor.state.selection.from
    const image = await api.addAsset(new Uint8Array(await file.arrayBuffer()))
    if (report.id !== id) return
    if (target === 'font-import') {
      if (!image.mime.startsWith('font/')) throw new Error('Выберите файл TTF или OTF.')
      const name = file.name.replace(/\.[^/.]+$/, '').replace(/[^\p{L}\p{N} _.-]/gu, '').trim() || 'Пользовательский шрифт'
      const face = new FontFace(name, `url(${assetUrl(image.hash)})`)
      await face.load()
      if (report.id !== id) return
      report.fonts = [...report.fonts.filter(font => font.name !== name), { name, asset: image.hash, embed: !!image.embed }]
      markChanged()
      notify(`Добавлен шрифт ${name}`)
      return
    }
    if (!image.mime.startsWith('image/')) throw new Error('Выберите изображение.')
    if (target === 'background' && !['image/png','image/jpeg','image/webp'].includes(image.mime)) throw new Error('Фон должен быть PNG, JPEG или WebP.')
    const probe = new Image()
    probe.src = assetUrl(image.hash)
    await probe.decode()
    if (report.id !== id) return
    if (target === 'background') changeBackground({asset:image.hash})
    else if (target === 'watermark') changeBackground({watermarkAsset:image.hash})
    else if (target === 'logo') changePage({headerLogo:image.hash})
    else if (target === 'analysis-image') changeBlock({asset:image.hash})
    else if (target === 'source-image') form.asset = image.hash
    else if (target === 'comparison') {
      pendingComparison = { hash: image.hash, name: file.name, reportId: id }
      notify('Выберите второе изображение для сравнения.')
      chooseAsset('comparison-second')
    } else {
      selectPosition(editor, Math.min(at, editor.state.doc.content.size - 1))
      const attrs = { asset: image.hash, name: file.name, id: crypto.randomUUID() }
      if (target === 'comparison-second' && pendingComparison?.reportId === id) {
        insertBlock({ type: 'imageBlock', attrs: { ...attrs, asset: pendingComparison.hash, name: pendingComparison.name, asset2: image.hash, name2: file.name } })
        pendingComparison = undefined
      } else if (target === 'inlineImage') editor.chain().focus().insertContent({type:'inlineImage',attrs}).run()
      else insertBlock({type:'imageBlock', attrs})
      paginator.invalidate(); scheduleLayout()
    }
  }

  function openModal(name: Modal, data: Record<string, string> = {}) {
    form = data
    formError = ''
    modal = name
    slash = null
  }

  function closeModal() { if (!exportBusy) { modal = null; void tick().then(() => editor?.commands.focus()); } }

  function openNote(pos?: number) {
    if (!editor) return
    const { from, to } = editor.state.selection
    const target = typeof pos === 'number' ? editor.state.doc.nodeAt(pos) : null
    openModal('footnote', target?.type.name === 'footnote' ? { pos: String(pos), ...target.attrs } : { at: String(to || from), text: '', url: '', source: '' })
  }

  function openSource(id = '') {
    const data = report.sources.find(item => item.id === id)
    openModal('source', data ? plain(data) as unknown as Record<string, string> : { title: '', url: '', type: sourceTypes[0], author: '', published: '', accessed: '', note: '', asset: '' })
  }

  function openLink() {
    if (!editor) return
    const { from, to } = editor.state.selection
    openModal('link', { text: editor.state.doc.textBetween(from, to), url: editor.getAttributes('link').href ?? '', from: String(from), to: String(to) })
  }

  function searchMatches(query: string) {
    const matches: { from: number; to: number }[] = []
    if (!editor || !query) return matches
    const needle = query.toLocaleLowerCase()
    editor.state.doc.descendants((node, pos) => {
      if (!node.isTextblock) return
      const text = node.textBetween(0, node.content.size, '', '\ufffc').toLocaleLowerCase()
      let index = text.indexOf(needle)
      while (index >= 0) { matches.push({ from: pos + 1 + index, to: pos + 1 + index + needle.length }); index = text.indexOf(needle, index + needle.length) }
      return false
    })
    return matches
  }

  function findMatch(previous = false, replace = false, all = false) {
    if (!editor) return
    const matches = searchMatches(form.query)
    if (!matches.length) { formError = 'Совпадений нет.'; return }
    const { from, to } = editor.state.selection
    const hit = previous ? matches.findLast(item => item.to <= from) ?? matches.at(-1)! : matches.find(item => item.from >= to) ?? matches[0]
    const exact = matches.find(item => item.from === from && item.to === to)
    if (replace) {
      const items = all ? [...matches].reverse() : [exact ?? hit]
      const tr = editor.state.tr
      for (const item of items) tr.insertText(form.replacement ?? '', item.from, item.to)
      editor.view.dispatch(tr)
      formError = `Заменено: ${items.length}`
    } else {
      editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, hit.from, hit.to)).scrollIntoView())
      formError = `${matches.indexOf(hit) + 1} из ${matches.length}`
    }
  }

  async function submit() {
    if (!editor || !modal) return
    const name = modal
    formError = ''
    try {
      if (name === 'new') {
        const title = form.title.trim() || defaultTitle, template = templates.find(item => item.id === form.template && item.kind === 'report')
        let next = newReport(title, form.folder.trim(), (reportTemplates[Number(form.template)]?.headings ?? []).map(heading=>$t(heading)))
        if (template?.kind === 'report') {
          next = { ...plain(template.payload), id: next.id, updated: next.updated, title, folder: next.folder, cursor: next.cursor }
          const cover = next.doc.content?.[0]?.content?.find(node => node.attrs?.styleId === 'title')
          if (cover) cover.content = [{ type: 'text', text: title }]
        }
        await switchReport(next, 'draft'); await saveNow(true)
      } else if (name === 'rename') {
        const title = form.title.trim()
        if (!title) throw new Error('Введите название отчёта.')
        report.title = title; report.folder = form.folder.trim(); markChanged(); await saveNow()
      } else if (name === 'delete') {
        await saveNow(); await api.remove(report.id); await installReport(blank(), 'draft'); await refreshCatalog()
      } else if (name === 'link') {
        const url = safeUrl(form.url)
        if (!url) throw new Error('Введите полный адрес HTTP, HTTPS или mailto.')
        const from = Number(form.from), to = Number(form.to)
        const displayed = form.text.trim() || url
        const before = editor.state.doc.textBetween(from, to)
        if (from !== to && before === displayed) editor.chain().focus().setTextSelection({ from, to }).setLink({ href: url }).run()
        else if (from === to && editor.isActive('link') && !form.text) editor.chain().focus().extendMarkRange('link').setLink({ href:url }).run()
        else editor.chain().focus().insertContentAt({ from, to }, { type:'text', text:displayed, marks:[{ type:'link', attrs:{href:url} }] }).run()
      } else if (name === 'footnote') {
        if (!form.text.trim() && !form.url.trim() && !form.source) throw new Error('Добавьте текст, адрес или источник.')
        if (form.url && !safeUrl(form.url)) throw new Error('Недопустимый адрес ссылки.')
        const attrs = { id: form.id || crypto.randomUUID(), text: form.text.trim(), url: safeUrl(form.url), source: form.source }
        if (form.pos) updateNode(editor, Number(form.pos), attrs)
        else editor.chain().focus().insertContentAt(Number(form.at), {type:'footnote',attrs}).run()
      } else if (name === 'table') {
        editor.chain().focus().insertTable({ rows:numeric(form.rows,3,1,100), cols:numeric(form.columns,3,1,25), withHeaderRow:form.header === 'yes' }).run()
        right = true; tab = 'block'
      } else if (name === 'source') {
        if (!form.title.trim()) throw new Error('Введите название источника.')
        if (form.url && !safeUrl(form.url)) throw new Error('Недопустимый адрес источника.')
        const source = { ...plain(form), id: form.id || crypto.randomUUID(), title: form.title.trim(), url: safeUrl(form.url) } as unknown as Source
        report.sources = form.id ? report.sources.map(item => item.id === source.id ? source : item) : [...report.sources, source]
        markChanged()
      } else if (name === 'style') {
        if (!form.name.trim() || !form.font.trim()) throw new Error('Укажите название и шрифт.')
        const data: Style = { name:form.name.trim(), font:form.font, size:numeric(form.size,11,4,144), color:form.color, line:numeric(form.line,1.48,.8,4), before:numeric(form.before,0,0,150), after:numeric(form.after,8,0,150) }
        report.styles[form.id || `custom-${crypto.randomUUID()}`] = data
        markChanged()
      } else if (name === 'goto') {
        const page = parsePageRange(form.page, layout.pages.length)
        if (page.length !== 1) throw new Error('Укажите одну страницу.')
        goTo(page[0])
      } else if (name === 'template') {
        if (!form.name.trim()) throw new Error('Введите название шаблона.')
        const kind = form.kind === 'page' ? 'page' : 'report'
        const payload = kind === 'page' ? plain(inspectorPage) : plain({ ...report, doc:editor.getJSON() })
        await api.saveTemplate(form.name.trim(), kind, payload)
        templates = await api.templates()
        notify('Шаблон сохранён')
      } else if (name === 'figure') {
        if (!form.target) throw new Error('Выберите рисунок.')
        const reference = {type:'figureRef',attrs:{target:form.target}}
        const active = blockAt(editor)
        if (active?.node.type.name === 'imageBlock') editor.chain().focus().insertContentAt(active.pos + active.node.nodeSize,{type:'paragraph',content:[reference]}).run()
        else editor.chain().focus().insertContent(reference).run()
      } else if (name === 'search') { findMatch(); return }
      else if (name === 'export') { await exportDocument(); return }
      closeModal()
    } catch (error) { formError = errorText(error) }
  }

  function availableFigures() {
    const items: { id: string; name: string }[] = []
    editor?.state.doc.descendants(node => { if (node.type.name === 'imageBlock' && node.attrs.numbered && node.attrs.id) items.push({ id:node.attrs.id, name:`Рис. ${items.length + 1} · ${node.attrs.caption || node.attrs.name || ''}` }) })
    return items
  }

  async function exportDocument(testPath?: string) {
    if (exportBusy || !editor) return null
    exportBusy = true
    issue = []
    try {
      if (document.fonts) await document.fonts.ready
      const settings = plain(exportSetup)
      const used = refreshLayout(settings.format === 'document' ? undefined : { format: settings.format })
      const indices = settings.mode === 'all' ? used.pages.map(page => page.index) : settings.mode === 'current' ? [current] : settings.mode === 'selected' ? selected.filter(index => index < used.pages.length) : parsePageRange(settings.range, used.pages.length)
      if (!indices.length) throw new Error('Отметьте страницы в панели «Страницы».')
      issue = await preflight(used, report, indices, settings, installed)
      if (issue.length) return null
      const html = await printHtml(used, report, indices, settings)
      const path = await api.exportPdf({ html, title:report.title, metadata:settings.metadata, bookmarks:settings.bookmarks, suggestedPath:testPath })
      if (path) { report.export = settings; markChanged(false); modal = null; notify('PDF сохранён') }
      return path
    } finally {
      if (exportSetup.format !== 'document') refreshLayout()
      exportBusy = false
    }
  }

  function showPanel(next: Tab) { if (right && tab === next) right = false; else { tab = next; right = true } }

  function action(name: string, value = '') {
    if (!editor) return
    const commands: Record<string, () => void> = {
      new: () => openModal('new', {title:'',folder:'',template:'0'}), rename: () => openModal('rename',{title:report.title,folder:report.folder}), delete: () => openModal('delete'),
      link: openLink, quote: () => insert('quote'), search: () => openModal('search',{query:'',replacement:''}),
      goto: () => openModal('goto',{page:String(current + 1)}),
      'save-project': () => run(async () => { await saveNow(true); const path = await api.saveProject(plain({ ...report, doc:editor!.getJSON() })); if (path) notify('Отчёт OSR сохранён') }),
      'open-project': () => run(async () => { const result = await api.openProject(); if (result) await switchReport(result); await refreshCatalog() }),
      duplicate: () => run(async () => { const next = plain({ ...report, id:crypto.randomUUID(), title:`${report.title} — копия`, doc:editor!.getJSON() }); await switchReport(next,'draft'); await saveNow(true) }),
      export: () => { exportSetup = { ...defaultExport, ...plain(report.export ?? {}) }; issue = []; openModal('export') },
      'style-edit': () => { const style = { ...paperStyles, ...report.styles }[value] ?? { ...paperStyles.body, name:'' }; openModal('style',{ id:value, ...Object.fromEntries(Object.entries(style).map(([k,v]) => [k,String(v)])) }) },
      'font-apply': () => { editor?.chain().focus().setFontFamily(value).run() },
      'font-favorite': () => { favorites = favorites.includes(value) ? favorites.filter(font => font !== value) : [...favorites,value]; run(() => api.preference('favorites',plain(favorites))) },
      'style-favorite': () => { favoriteStyles = favoriteStyles.includes(value) ? favoriteStyles.filter(style => style !== value) : [...favoriteStyles,value]; run(() => api.preference('favoriteStyles',plain(favoriteStyles))) },
      'text-color': () => { editor?.chain().focus().setColor(value).run(); rememberColor(value) },
      'highlight-color': () => { editor?.chain().focus().setHighlight({color:value}).run(); rememberColor(value) },
      'source-edit': () => openSource(value), 'source-open': () => run(() => api.openLink(report.sources.find(item => item.id === value)?.url ?? '')),
      'source-insert': () => { const source = report.sources.find(item => item.id === value); if (source) editor?.chain().focus().insertContent({type:'text',text:source.title,marks:source.url ? [{type:'link',attrs:{href:source.url}}] : []}).run() },
      'page-template-save': () => openModal('template',{kind:'page',name:''}), 'report-template-save': () => openModal('template',{kind:'report',name:''}),
      'page-template-apply': () => { const item = templates.find(template => template.id === value); if (item?.kind === 'page') changePage(plain(item.payload)) },
      'template-remove': () => run(async () => { await api.deleteTemplate(value); templates = await api.templates() }),
      'remove-break': () => { const active = blockAt(editor!); if (active?.node.type.name === 'pageBreak') editor?.chain().focus().deleteRange({from:active.pos,to:active.pos + active.node.nodeSize}).run() },
      'original-image': () => { const target = editor && blockAt(editor); if (target?.node.attrs.asset) run(() => api.saveAsset(target.node.attrs.asset,target.node.attrs.name || 'Изображение')) },
      'clean-image': () => run(async () => {
        const node = blockAt(editor!)?.node
        if (!node?.attrs.asset) return
        const response = await fetch(assetUrl(node.attrs.asset))
        const bitmap = await createImageBitmap(await response.blob())
        try {
          if (bitmap.width * bitmap.height > 40_000_000) throw new Error('Для экспорта PNG уменьшите исходное изображение до 40 Мп.')
          const canvas = document.createElement('canvas')
          canvas.width = bitmap.width; canvas.height = bitmap.height
          canvas.getContext('2d')!.drawImage(bitmap,0,0)
          const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve,'image/png'))
          if (!blob) throw new Error('Не удалось подготовить PNG.')
          if (await api.saveRaster(new Uint8Array(await blob.arrayBuffer()),node.attrs.name || 'Изображение')) notify('PNG без исходных метаданных сохранён')
        } finally { bitmap.close() }
      }),
      'figure-reference': () => openModal('figure',{target:blockAt(editor!)?.node.attrs.id ?? availableFigures()[0]?.id ?? ''}),
      'row-add': () => { editor?.chain().focus().addRowAfter().run() }, 'row-remove': () => { editor?.chain().focus().deleteRow().run() },
      'col-add': () => { editor?.chain().focus().addColumnAfter().run() }, 'col-remove': () => { editor?.chain().focus().deleteColumn().run() },
      'cell-merge': () => { if (!editor?.chain().focus().mergeCells().run()) notify('Выделите несколько соседних ячеек.') }, 'cell-split': () => { editor?.chain().focus().splitCell().run() },
      'cell-color': () => { editor?.chain().focus().setCellAttribute('background',value).run() }, 'header-row': () => { editor?.chain().focus().toggleHeaderRow().run() }, 'table-remove': () => { editor?.chain().focus().deleteTable().run() },
      'copy-format': () => { const selection = editor!.state.selection; copiedFormat = { marks:(editor!.state.storedMarks ?? selection.$from.marks()).map(mark => ({type:mark.type.name,attrs:plain(mark.attrs)})),attrs:blockAt(editor!)?.node.isTextblock ? plain(blockAt(editor!)!.node.attrs) : undefined }; notify('Оформление скопировано') },
      'apply-format': () => { if (!copiedFormat) { notify('Сначала скопируйте оформление.'); return }; const chain = editor!.chain().focus().unsetAllMarks(); for (const mark of copiedFormat.marks) chain.setMark(mark.type,mark.attrs); chain.run(); if(copiedFormat.attrs) changeBlock(copiedFormat.attrs) },
    }
    if (name in commands) commands[name]()
    else if (['background','watermark','logo','analysis-image','font-import'].includes(name)) chooseAsset(name as AssetTarget)
  }

  function rememberColor(value: string) {
    recentColors = [value,...recentColors.filter(color => color !== value)].slice(0,6)
    run(() => api.preference('recentColors',plain(recentColors)))
  }

  function navHeading(pos: number, page: number) { goTo(page); if (editor) { selectPosition(editor,pos + 1); editor.commands.focus(undefined,{scrollIntoView:false}) } }

  function trackBlock(event: PointerEvent) {
    if (!editor || dragging || !(event.target instanceof Element) || event.buttons) return
    const paperSection = event.target.closest('.sheet-section')
    if (!paperSection) return
    let element = event.target
    while (element.parentElement !== paperSection && element.parentElement) element = element.parentElement
    if (!(element instanceof HTMLElement) || element.matches('.flow-spacer, [data-page-break]')) { dragHandle = null; return }
    if (!editor.view.dom.contains(element)) { dragHandle = null; return }
    const inside = editor.view.posAtDOM(element, 0)
    if (inside < 0 || inside > editor.state.doc.content.size) { dragHandle = null; return }
    const resolved = editor.state.doc.resolve(inside)
    const pos = editor.view.nodeDOM(inside) === element ? inside : resolved.depth >= 2 ? resolved.before(2) : inside
    const node = editor.state.doc.nodeAt(pos)
    if (editor.view.nodeDOM(pos) !== element || !node || !NodeSelection.isSelectable(node)) { dragHandle = null; return }
    const bounds = element.getBoundingClientRect(), stack = paperStack.getBoundingClientRect()
    const x = (bounds.left - stack.left) / zoom - 23, y = (bounds.top - stack.top) / zoom + 1
    if (dragHandle?.pos !== pos || dragHandle.x !== x || dragHandle.y !== y) dragHandle = { pos, x, y }
  }

  function startBlockDrag(event: DragEvent) {
    if (!editor || !dragHandle || !event.dataTransfer) return
    const view = editor.view
    const node = dragHandle.pos < view.state.doc.content.size && view.state.doc.nodeAt(dragHandle.pos)
    if (!node || !NodeSelection.isSelectable(node)) { event.preventDefault(); return }
    const selection = NodeSelection.create(view.state.doc, dragHandle.pos)
    const block = view.nodeDOM(selection.from)
    const { dom, text, slice } = view.serializeForClipboard(selection.content())
    view.dispatch(view.state.tr.setSelection(selection))
    event.dataTransfer.setData('text/html', dom.innerHTML)
    event.dataTransfer.setData('text/plain', text)
    event.dataTransfer.effectAllowed = 'copyMove'
    if (block instanceof HTMLElement) event.dataTransfer.setDragImage(block, 10, 10)
    view.dragging = { slice, move: true }
    dragging = true
    if (isAlignableText(node)) {
      let centerOffset: number | null = null
      if (block instanceof HTMLElement && ['', null, 'left', 'start'].includes(node.attrs.textAlign) && node.textContent) {
        const range = document.createRange()
        range.selectNodeContents(block)
        const text = range.getBoundingClientRect()
        const firstLine = range.getClientRects()[0]
        if (firstLine && text.width && text.height - firstLine.height <= 1) {
          const inset = numeric(node.attrs.left, 0, 0, 100) * pxPerMm
          centerOffset = (text.left + text.width / 2 - block.getBoundingClientRect().left) / zoom - inset
        }
      }
      textDrag = { pos: selection.from, node, clientX: event.clientX, centerOffset }
    } else textDrag = null
  }

  function startEditorDrag() {
    dragging = Boolean(editor?.view.dragging?.slice.size)
  }

  function placementAt(event: DragEvent) {
    if (!dragging || !editor?.view.dragging || !viewport || !paperStack) return null
    const visible = viewport.getBoundingClientRect()
    const stack = paperStack.getBoundingClientRect()
    const x = (event.clientX - stack.left) / zoom, y = (event.clientY - stack.top) / zoom
    const page = layout.pages.find(page => y >= page.y && y < page.y + page.geometry.height)
    if (!page || event.clientX < visible.left || event.clientX > visible.right || event.clientY < visible.top || event.clientY > visible.bottom || Math.abs(x - layout.width / 2) > page.geometry.width / 2) return null
    return alignmentGuide(page, x - (layout.width - page.geometry.width) / 2, y - page.y, zoom, event.clientX, textDrag)
  }

  function trackGuide(event: DragEvent) {
    if (!dragging) return
    const next = placementAt(event)
    if (guide?.index !== next?.index || guide?.position !== next?.position || guide?.x !== next?.x || guide?.y !== next?.y) guide = next
  }

  function dropTextBlock(event: DragEvent, moved: boolean) {
    if (!editor || !textDrag) return false
    const placement = placementAt(event)
    if (!placement || placement.indent === null) return false
    return dropAlignedBlock(editor, textDrag.node, textDrag.pos, placement.position, placement.indent, moved)
  }

  function endDrag() {
    if (dragging && editor) editor.view.dragging = null
    dragging = false
    textDrag = null
    guide = null
    dragHandle = null
  }

  function stageClick(event: MouseEvent) {
    if (!editor || !(event.target instanceof Element)) return
    const target = event.target
    const marker = target.closest<HTMLElement>('.note-ref')
    if (marker) {
      event.preventDefault()
      const id = String(marker.dataset.noteId || '').replace(/[^a-z0-9-]/gi,'')
      if ((event.ctrlKey || event.metaKey) && id) document.getElementById(`note-${id}`)?.scrollIntoView({block:'center'})
      else openNote(editor.view.posAtDOM(marker,0))
      return
    }
    const link = target.closest<HTMLAnchorElement>('a[href]')
    if (link) {
      event.preventDefault()
      const href = link.getAttribute('href') ?? ''
      if (href.startsWith('#heading-')) { const heading = layout.headings.find(item => `#${item.id}` === href); if (heading) navHeading(heading.pos,heading.page) }
      else if (href.startsWith('#figure-')) document.getElementById(href.slice(1))?.scrollIntoView({block:'center'})
      else if ((event.ctrlKey || event.metaKey || link.closest('.directory-block,.page-notes,.analysis-block')) && safeUrl(href)) run(() => api.openLink(href))
      return
    }
    const figure = target.closest('figure.report-figure')
    if (figure && !target.closest('.image-resize')) {
      const pos = editor.view.posAtDOM(figure,0)
      const next = editor.state.doc.nodeAt(pos)
      if (next?.type.name === 'imageBlock') selectPosition(editor,pos,true)
      right = true; tab = 'block'
    }
  }

  function beginResize(event: PointerEvent) {
    if (!editor || !(event.target instanceof HTMLElement) || !event.target.matches('.image-resize')) return
    const figure = event.target.closest<HTMLElement>('.report-figure'), block = blockAt(editor)
    if (!figure || block?.node.type.name !== 'imageBlock') return
    event.preventDefault(); event.stopPropagation()
    const start = event.clientX, width = block.node.attrs.width as number
    let next = width
    const onMove = (event: PointerEvent) => { next = numeric(width + (event.clientX - start) / figure.getBoundingClientRect().width * 100, width, 5, 100); figure.style.setProperty('--figure-width', `${next}%`) }
    const onEnd = () => { window.removeEventListener('pointermove',onMove); window.removeEventListener('pointercancel',onEnd); changeBlock({width:next}) }
    window.addEventListener('pointermove',onMove)
    window.addEventListener('pointerup',onEnd,{once:true})
    window.addEventListener('pointercancel',onEnd,{once:true})
  }

  function chooseSlash(name: string) {
    if (!editor || !slash) return
    const from = slash.start, to = editor.state.selection.from
    slash = null
    editor.chain().focus().deleteRange({from,to}).run()
    insert(name)
  }

  function keydown(event: KeyboardEvent) {
    if (event.key === 'Escape' && dragging) endDrag()
    if (slash && slashItems.length && ['ArrowDown','ArrowUp','Enter','Escape'].includes(event.key)) {
      event.preventDefault(); event.stopPropagation()
      if (event.key === 'Escape') slash = null
      else if (event.key === 'Enter') chooseSlash(slashItems[slash.active]?.id ?? slashItems[0].id)
      else slash.active = (slash.active + slashItems.length + (event.key === 'ArrowUp' ? -1 : 1)) % slashItems.length
      return
    }
    if ((!event.ctrlKey && !event.metaKey) || event.altKey || modal) return
    const key = event.code.startsWith('Key') ? event.code.slice(3).toLowerCase() : event.key.toLowerCase()
    const name = { n:'new', o:'open-project', k:'link', f:'search', h:'search', p:'export' }[key]
    if (name) { event.preventDefault(); action(name) }
    else if (key === 's') { event.preventDefault(); if (event.shiftKey) action('save-project'); else run(() => saveNow(true)) }
    else if (event.key === 'Enter') { event.preventDefault(); insert('pageBreak') }
    else if (editor?.isFocused && ['b','i','u','y','z'].includes(key)) {
      event.preventDefault()
      event.stopPropagation()
      const chain = editor.chain().focus()
      if (key === 'b') chain.toggleBold().run()
      else if (key === 'i') chain.toggleItalic().run()
      else if (key === 'u') chain.toggleUnderline().run()
      else if (key === 'y' || event.shiftKey) chain.redo().run()
      else chain.undo().run()
    }
  }

  onMount(() => {
    const changedTheme = () => { systemDark = systemTheme.matches }
    systemTheme.addEventListener('change', changedTheme)
    void loadLanguage();
    const loaded = () => { paginator.invalidate(); scheduleLayout(35) }
    const leaveWindow = (event: DragEvent) => { if (!event.relatedTarget) guide = null }
    window.addEventListener('keydown',keydown,true)
    window.addEventListener('dragover',trackGuide)
    window.addEventListener('dragleave',leaveWindow)
    window.addEventListener('dragend',endDrag)
    window.addEventListener('drop',endDrag)
    document.fonts.addEventListener('loadingdone',loaded)
    host.addEventListener('load',loaded,true)
    run(async () => {
      if (!api) throw new Error('Откройте редактор через настольное приложение.')
      const [preferences, starred, storedTemplates, starredStyles, colors] = await Promise.all([api.preference<{theme?:'system'|'light'|'dark';dark?:boolean;spellcheck:boolean}>('ui'), api.preference<string[]>('favorites'), api.templates(),api.preference<string[]>('favoriteStyles'),api.preference<string[]>('recentColors')])
      theme = preferences?.theme ?? 'system'; spellcheck = preferences?.spellcheck ?? true; favorites = starred ?? []; templates = storedTemplates
      favoriteStyles = starredStyles ?? []; recentColors = colors ?? []
      api.languages(spellcheck)
      await refreshCatalog()
      const last = catalog[0] && await api.load(catalog[0].id)
      try { await installReport(last ?? blank(), last ? 'saved' : 'draft') }
      catch (error) { await installReport(blank(), 'draft'); notify(`Отчёт не удалось открыть. ${errorText(error)}`) }
      const query = (window as Window & LocalFonts).queryLocalFonts
      if (query) void query.call(window).then(items => installed = items.map(item => item.family)).catch(() => {})
      if (api.testMode) Object.assign(window, { __polya: {
        load: (value: Report) => installReport(value,'draft'), newReport, get: () => plain({ ...report, doc:editor!.getJSON() }),
        state: () => ({ pages: layout.pages.map(page => ({ index:page.index, y:page.y, bodyTop:page.bodyTop, bodyBottom:page.bodyBottom, height:page.geometry.height, width:page.geometry.width, parts:page.parts.map(part => ({pos:part.block.pos, text:part.block.node.textContent.slice(0,95), height:part.end - part.start, y:part.y, start:part.start, kind:part.block.node.type.name})), notes:page.notes, issue:page.issue })), duration:layout.duration, headings:layout.headings, status }),
        refresh: () => refreshLayout().pages.length, save: () => saveNow(true), insert, goTo, pickReport,
        page: (change: Partial<PageSettings>) => changePage(change),
        pdf: (path: string, change: Partial<ExportSettings> = {}) => { exportSetup = { ...defaultExport, ...change }; return exportDocument(path) },
        issues: () => plain(issue), select: (pos: number) => selectPosition(editor!,pos),
        deleteFrom: (from: number, to: number) => editor!.commands.deleteRange({from,to}),
      } })
    })
    if (api) {
      api.onClosing(() => { void saveNow().then(() => api.closeReady(), error => notify(errorText(error))) })
      api.onOpened(next => run(async () => { await switchReport(next); await refreshCatalog() }))
      api.onCommand(action)
    }
    return () => { systemTheme.removeEventListener('change',changedTheme); window.removeEventListener('keydown',keydown,true); window.removeEventListener('dragover',trackGuide); window.removeEventListener('dragleave',leaveWindow); window.removeEventListener('dragend',endDrag); window.removeEventListener('drop',endDrag); document.fonts.removeEventListener('loadingdone',loaded); host.removeEventListener('load',loaded,true); editor?.destroy(); clearTimeout(layoutTime); clearTimeout(saveTime); clearTimeout(cursorTime); clearTimeout(searchTime); clearTimeout(toastTime) }
  })

  $effect(() => {
    void $language;
    if(editor){editor.view.dom.setAttribute('aria-label',$t('Текст отчёта'));paginator.invalidate();scheduleLayout();}
    const css = stylesheet(report)
    const style = document.createElement('style')
    style.textContent = css
    document.head.append(style)
    return () => style.remove()
  })
</script>

<div class="application" class:dark class:focus class:draft>
  <header class="topbar">
    <div class="brand"><span class="brand-symbol" aria-hidden="true"><i></i><i></i><i></i></span><strong>Polya</strong></div>
    <div class="top-divider"></div>
    <details class="drop file-menu"><summary class="text-button">{$t("Файл ")}<ChevronDown size={12}/></summary><div class="drop-menu">
      {#each [['new','Новый отчёт','Ctrl+N'],['open-project','Открыть OSR','Ctrl+O'],['save','Сохранить','Ctrl+S'],['save-project','Сохранить как OSR','Ctrl+Shift+S'],['rename','Переименовать и переместить',''],['duplicate','Дублировать отчёт',''],['report-template-save','Сохранить шаблон отчёта',''],['delete','Удалить отчёт','']] as [command,label,keys]}
        <button onclick={event => { (event.currentTarget.closest('details')!).open = false; if (command === 'save') run(() => saveNow(true)); else action(command) }}>{$t(label)}{#if keys}<kbd>{keys}</kbd>{/if}</button>
      {/each}
    </div></details>
    <div class="title-path"><span>{$t("Отчёты")}</span><span class="slash-divider">/</span><button title={$t("Свойства отчёта")} onclick={() => action('rename')}>{report.title}</button></div>
    <div class="top-actions">
      <select class="language-select" aria-label={$t("Language / Язык")} value={$language} onchange={event=>void setLanguage(event.currentTarget.value as 'en'|'ru')}><option value="en">{$t("English")}</option><option value="ru">{$t("Русский")}</option></select>
      <select class="tool-select theme-choice" aria-label={$t("Тема")} title={$t("Тема")} bind:value={theme} onchange={() => run(() => api.preference('ui',{theme,spellcheck}))}>
        <option value="system">{$t("Follow system")}</option><option value="light">{$t("Светлая тема")}</option><option value="dark">{$t("Тёмная тема")}</option>
      </select>
      <button class="icon" aria-label={$t("Свойства страницы")} title={$t("Свойства страницы")} class:pressed={right && tab === 'page'} onclick={() => showPanel('page')}><Settings2 size={18}/></button>
      <button class="primary export-button" onclick={() => action('export')}><FileDown size={15}/>{$t(" Экспорт PDF")}</button>
    </div>
  </header>

  <div class="formatbar">
    <button class="icon sidebar-toggle" aria-label={left ? $t("Свернуть навигацию") : $t("Показать навигацию")} title={$t("Панель навигации")} class:pressed={left && !focus} onclick={() => { if (focus) focus = false; else left = !left }}><PanelLeft size={17}/></button>
    <Toolbar {editor} {report} {revision} {fonts} {favorites} {favoriteStyles} {recentColors} {applyStyle} {insert} {action}/>
    <button class="icon find-tool" title={$t("Поиск по тексту (Ctrl+F)")} aria-label={$t("Поиск по тексту")} onclick={() => action('search')}><Search size={16}/></button>
  </div>

  <div class="workspace">
    {#if left && !focus}
      <aside class="sidebar" aria-label={$t("Навигация")}>
        <div class="panel-heading"><h2>{$t("Рабочая область")}</h2><button class="icon" aria-label={$t("Новый отчёт")} title={$t("Новый отчёт")} onclick={() => action('new')}><Plus size={17}/></button></div>
        <nav class="side-tabs" aria-label={$t("Виды навигации")}>
          <button class:current={side === 'library'} title={$t("Отчёты")} aria-label={$t("Отчёты")} onclick={() => side = 'library'}><FolderOpen size={15}/><span>{$t("Отчёты")}</span></button>
          <button class:current={side === 'outline'} title={$t("Структура")} aria-label={$t("Структура")} onclick={() => side = 'outline'}><ListTree size={16}/><span>{$t("Структура")}</span></button>
          <button class:current={side === 'pages'} title={$t("Страницы")} aria-label={$t("Страницы")} onclick={() => side = 'pages'}><LayoutPanelLeft size={15}/><span>{$t("Страницы")}</span></button>
        </nav>
        <div class="sidebar-content">
          {#if side === 'library'}
            <label class="library-search"><Search size={15}/><input aria-label={$t("Поиск по отчётам")} bind:value={libraryQuery} placeholder={$t("Найти отчёт")} oninput={() => { clearTimeout(searchTime); searchTime = window.setTimeout(() => run(refreshCatalog),160) }}/>{#if libraryQuery}<button class="icon" aria-label={$t("Очистить поиск")} onclick={() => { libraryQuery = ''; run(refreshCatalog) }}><X size={13}/></button>{/if}</label>
            <div class="documents">
              {#if status === 'draft' || !catalog.some(item => item.id === report.id) && !libraryQuery}
                <button class="document-row active" onclick={() => goTo(current)}><FileText size={17}/><span><strong>{report.title}</strong><small>{$t("Текущий черновик")}</small></span></button>
              {/if}
              {#if libraryQuery && !catalog.length}<p class="panel-empty">{$t("Отчёты не найдены.")}</p>{/if}
              {#each folders as folder}
                <section class="folder-group"><h3>{folder || $t(libraryQuery ? 'Результаты' : 'Недавние')}</h3>
                  {#each catalog.filter(item => item.folder === folder) as item (item.id)}
                    <div class="document-entry" class:active={item.id === report.id}>
                      <button class="document-row" onclick={() => run(() => pickReport(item.id))}><FileText size={16}/><span><strong>{item.title}</strong><small>{new Intl.DateTimeFormat($language === 'ru' ? 'ru-RU' : 'en-GB',{dateStyle:'medium'}).format(item.updated)}</small></span></button>
                      <button class="icon document-open" title={$t("Открыть с выбранной страницы")} aria-label={$t("Выбрать страницу отчёта {0}", item.title)} onclick={() => { run(async () => { await pickReport(item.id); action('goto') }) }}><ArrowRight size={13}/></button>
                    </div>
                  {/each}
                </section>
              {/each}
            </div>
            <div class="sidebar-bottom"><button class="secondary" onclick={() => action('new')}><FilePlus2 size={15}/>{$t(" Новый отчёт")}</button><button class="icon" title={$t("Открыть OSR")} aria-label={$t("Открыть OSR")} onclick={() => action('open-project')}><FolderOpen size={16}/></button></div>
          {:else if side === 'outline'}
            {#if !layout.headings.length}<p class="panel-empty"><ListTree size={17}/>{$t(" Заголовки появятся здесь во время редактирования.")}</p>{/if}
            <div class="outline-list">{#each layout.headings as heading (heading.id)}<button style:padding-left={$t("{0}px", 9 + (heading.level - 1) * 11)} onclick={() => navHeading(heading.pos,heading.page)}><span>{heading.text}</span><small>{heading.page + 1}</small></button>{/each}</div>
            <div class="sidebar-bottom"><button class="secondary" onclick={() => insert('toc')}><BookOpen size={15}/>{$t(" Вставить оглавление")}</button></div>
          {:else}
            <div class="pages-menu"><span>{layout.pages.length}{$t(" стр.")}{selected.length ? $t(" · {0} выбрано", selected.length) : ''}</span><button onclick={() => selected = selected.length ? [] : layout.pages.map(page => page.index)}>{selected.length ? $t("Снять") : $t("Выбрать все")}</button></div>
            <div class="thumbnail-list">{#each layout.pages as page (page.index)}
              <div class="thumbnail-card" class:active={current === page.index}>
                <label class="thumb-check"><input type="checkbox" checked={selected.includes(page.index)} aria-label={$t("Выбрать страницу {0}", page.index + 1)} onchange={() => selectedPage(page.index,true)}/></label>
                <button aria-label={$t("Страница {0}", page.index + 1)} onclick={event => selectedPage(page.index,event.ctrlKey || event.metaKey)}><div class="thumbnail" style:height={$t("{0}px", page.geometry.height * 108 / page.geometry.width)} use:thumbnail={{page,layout,report}}></div><span>{page.index + 1}</span></button>
              </div>
            {/each}</div>
          {/if}
        </div>
      </aside>
    {/if}

    <main class="canvas">
      <div class="canvas-head"><div class="canvas-meta"><FileText size={14}/><span>{visiblePage?.settings.format === 'Custom' ? $t("Свой формат") : visiblePage?.settings.format ?? 'A4'}</span><i></i><span>{visiblePage?.settings.landscape ? $t("Альбомная") : $t("Книжная")}</span></div>
        <div class="canvas-tools">{#if visiblePage?.issue}<button class="quiet" title={$t(visiblePage.issue)} onclick={() => notify(visiblePage!.issue!)}><CircleAlert size={14}/>{$t(" Размер блока")}</button>{/if}<button class="quiet" onclick={() => showPanel('sources')}>{$t("Источники")}{report.sources.length ? ` · ${report.sources.length}` : ''}</button><button class="quiet" onclick={() => showPanel('block')}>{$t("Блок")}</button><button class="quiet" onclick={() => showPanel('page')}>{$t("Параметры листа")}</button></div>
      </div>
      <div class="viewport" bind:this={viewport} bind:clientWidth={viewportWidth} bind:clientHeight={viewportHeight} onscroll={navigatePage}>
        <div class="paper-stage" style:width={$t("{0}px", Math.max(layout.width * zoom, 200))} style:height={$t("{0}px", Math.max(layout.height * zoom, 150))}>
          <div class="paper-stack" class:aligning={!!textDrag} bind:this={paperStack} style:width={$t("{0}px", layout.width)} style:margin-left={$t("{0}px", -layout.width / 2)} style:transform={$t("scale({0})", zoom)} onpointerleave={() => { if (!dragging) dragHandle = null }} role="presentation">
            <div class="paper-underlays" bind:this={under}></div>
            <div class="editor-host" data-empty={status === 'draft' && counts.words <= 2 ? 'true' : undefined} bind:this={host} onclick={stageClick} onpointerdown={beginResize} onpointermove={trackBlock} ondragstart={startEditorDrag} role="presentation"></div>
            <div class="paper-overlays" bind:this={over} onclick={stageClick} role="presentation"></div>
            {#if dragHandle}
              <button class="block-drag-handle" style:left={$t("{0}px", dragHandle.x)} style:top={$t("{0}px", dragHandle.y)} draggable="true" aria-label={$t("Перетащить блок")} title={$t("Перетащить блок")} ondragstart={startBlockDrag} onclick={() => editor && dragHandle && selectPosition(editor,dragHandle.pos,true)}><GripVertical size={15}/></button>
            {/if}
            {#if guide && guidePage}
              <div class="drag-guides" aria-hidden="true" style:top={$t("{0}px", guidePage.y)} style:width={$t("{0}px", guidePage.geometry.width)} style:height={$t("{0}px", guidePage.geometry.height)}>
                {#if guide.x !== null}<span class="guide-vertical" style:left={$t("{0}px", guide.x)}></span>{/if}
                <span class="guide-horizontal" style:top={$t("{0}px", guide.y)} style:left={$t("{0}px", guidePage.geometry.left)} style:right={$t("{0}px", guidePage.geometry.right)}></span>
              </div>
            {/if}
          </div>
        </div>
      </div>
    </main>

    {#if right && !focus}
      <Inspector {editor} {revision} {report} page={inspectorPage} {templates} {fonts} {favorites} {favoriteStyles} {tab} {scope} selectTab={value => tab = value} selectScope={value => scope = value} {changePage} {changeBackground} {changeBlock} {action} close={() => right = false}/>
    {/if}
  </div>

  <footer class="statusbar">
    <div class="status-left"><button class="quiet" title={$t("Перейти к странице")} onclick={() => action('goto')}>{$t("Страница ")}{current + 1}{$t(" из ")}{Math.max(1,layout.pages.length)}</button><span class="status-separator"></span><span title={$t("Курсор на странице {0}", caretPage + 1)}>{counts.words.toLocaleString($language === 'ru' ? 'ru-RU' : 'en-GB')}{$t(" слов")}</span><span class="character-count">{counts.chars.toLocaleString($language === 'ru' ? 'ru-RU' : 'en-GB')}{$t(" зн.")}</span></div>
    <div class="status-right"><button class="quiet save-status" class:failed={status === 'failed'} title={$t("Сохранить сейчас")} onclick={() => run(() => saveNow(true))}>{#if status === 'failed'}<CircleAlert size={13}/>{:else if status === 'saved'}<Check size={13}/>{:else}<span class="status-dot"></span>{/if}{$t(statusLabels[status])}</button><span class="status-separator"></span>
      {#if status === 'failed'}<button class="quiet" onclick={() => run(recoverReport)}>{$t("Сохранить копию и обновить")}</button>{/if}
      <details class="drop upward"><summary class="quiet" title={$t("Вид документа")} aria-label={$t("Вид документа")}><Maximize size={14}/></summary><div class="drop-menu"><button onclick={event => { focus = !focus; event.currentTarget.closest('details')!.open = false }}>{focus ? $t("Показать панели") : $t("Режим фокуса")}</button><button onclick={event => { draft = !draft; event.currentTarget.closest('details')!.open = false }}>{draft ? $t("Показать границы") : $t("Скрыть границы страниц")}</button><button onclick={event => { spellcheck = !spellcheck; editor?.view.dom.setAttribute('spellcheck',String(spellcheck)); api.languages(spellcheck); run(() => api.preference('ui',{theme,spellcheck})); event.currentTarget.closest('details')!.open = false }}>{spellcheck ? $t("Выключить орфографию") : $t("Включить орфографию")}</button></div></details>
      <select class="zoom-select" aria-label={$t("Масштаб")} value={zoomChoice} onchange={event => zoomChoice = event.currentTarget.value}>{#each ['50','75','100','125','150'] as value}<option {value}>{value}%</option>{/each}<option value="fit-width">{$t("По ширине")}</option><option value="fit-page">{$t("Весь лист")}</option></select>
    </div>
  </footer>
</div>

<input type="file" class="visually-hidden" tabindex="-1" bind:this={assetInput} accept={importAccept} onchange={event => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (file) run(() => addFile(file,assetTarget)) }}/>

{#if slash && slashItems.length}
  <div class="slash-menu" style:left={$t("{0}px", slash.x)} style:top={$t("{0}px", slash.y)} aria-label={$t("Вставить блок")}>
    {#each slashItems as item, index}<button class:current={slash.active === index} onmousedown={event => event.preventDefault()} onclick={() => chooseSlash(item.id)}>{$t(item.label)}</button>{/each}
  </div>
{/if}

{#if message}<div class="toast" role="status">{$t(message)}</div>{/if}

{#snippet formField(label: string, field: string, type = 'text', placeholder = '')}
  <label class="field"><span>{$t(label)}</span><input {type} placeholder={$t(placeholder)} value={form[field] ?? ''} maxlength={type === 'text' ? 250 : undefined} oninput={event => form[field] = event.currentTarget.value}/></label>
{/snippet}

{#if modal}
  <Dialog title={$t(modalTitles[modal])} close={closeModal} wide={modal === 'export' || modal === 'source'}>
    <form class="dialog-body" onsubmit={event => {event.preventDefault(); void submit()}}>
      {#if modal === 'new' || modal === 'rename'}
        {@render formField('Название','title','text',defaultTitle)}
        {@render formField('Папка проекта','folder','text','Например, открытые источники')}
        {#if modal === 'new'}<label class="field"><span>{$t("Шаблон")}</span><select bind:value={form.template}>{#each reportTemplates as template,index}<option value={String(index)}>{$t(template.name)}</option>{/each}{#each templates.filter(item => item.kind === 'report') as template}<option value={template.id}>{$t(template.name)}</option>{/each}</select></label>{/if}
      {:else if modal === 'delete'}
        <p>«{report.title}{$t("» будет удалён из локальной библиотеки. Сохранённые файлы OSR и PDF останутся на диске.")}</p>
      {:else if modal === 'link'}
        {@render formField('Отображаемый текст','text')}{@render formField('Адрес','url','text','https://')}
        {#if safeUrl(form.url)}<div class="button-row"><button type="button" class="secondary" onclick={() => run(() => api.openLink(form.url))}>{$t("Открыть ссылку")}</button><button type="button" class="secondary" onclick={() => {editor?.chain().focus().extendMarkRange('link').unsetLink().run(); closeModal()}}>{$t("Удалить ссылку")}</button></div>{/if}
      {:else if modal === 'footnote'}
        <label class="field"><span>{$t("Текст сноски")}</span><textarea rows="4" bind:value={form.text}></textarea></label>
        {@render formField('URL','url','text','https://')}
        <label class="field"><span>{$t("Источник из реестра")}</span><select bind:value={form.source}><option value="">{$t("Без источника")}</option>{#each report.sources as source}<option value={source.id}>{source.title}</option>{/each}</select></label>
        {#if form.pos}<button type="button" class="secondary" onclick={() => {const pos = Number(form.pos); editor?.chain().focus().deleteRange({from:pos,to:pos + 1}).run(); closeModal()}}>{$t("Удалить сноску")}</button>{/if}
      {:else if modal === 'table'}
        <div class="grid-two">{@render formField('Строки','rows','number')}{@render formField('Столбцы','columns','number')}</div>
        <label class="check"><input type="checkbox" checked={form.header === 'yes'} onchange={event => form.header = event.currentTarget.checked ? 'yes' : 'no'}/>{$t(" Строка заголовка")}</label>
      {:else if modal === 'source'}
        {@render formField('Название','title')}{@render formField('URL','url','text','https://')}
        <div class="grid-two"><label class="field"><span>{$t("Тип")}</span><select bind:value={form.type}>{#each sourceTypes as type}<option value={type}>{$t(type)}</option>{/each}</select></label>{@render formField('Автор или организация','author')}</div>
        <div class="grid-two">{@render formField('Дата публикации','published','date')}{@render formField('Дата обращения','accessed','date')}</div>
        <label class="field"><span>{$t("Примечание")}</span><textarea rows="3" bind:value={form.note}></textarea></label>
        <div class="button-row"><button type="button" class="secondary" onclick={() => chooseAsset('source-image')}>{form.asset ? $t("Заменить скриншот") : $t("Приложить скриншот")}</button>{#if form.asset}<button type="button" class="icon" aria-label={$t("Удалить скриншот")} onclick={() => form.asset = ''}><X size={16}/></button>{/if}{#if form.id}<button type="button" class="secondary" onclick={() => {report.sources = report.sources.filter(item => item.id !== form.id); markChanged(); closeModal()}}>{$t("Удалить источник")}</button>{/if}</div>
        {#if form.asset}<img class="attached-preview" src={assetUrl(form.asset)} alt={$t("Скриншот источника")}/>{/if}
      {:else if modal === 'style'}
        {@render formField('Название стиля','name')}
        <label class="field"><span>{$t("Шрифт")}</span><input bind:value={form.font} list="available-fonts"/></label>
        <div class="grid-two">{@render formField('Размер, пт','size','number')}{@render formField('Цвет','color','color')}{@render formField('Межстрочный','line','text')}{@render formField('До абзаца, пт','before','number')}{@render formField('После абзаца, пт','after','number')}</div>
      {:else if modal === 'search'}
        {@render formField('Найти','query')}{@render formField('Заменить на','replacement')}
        <div class="button-row"><button type="button" class="icon" title={$t("Предыдущее совпадение")} aria-label={$t("Предыдущее совпадение")} onclick={() => findMatch(true)}><ArrowUp size={16}/></button><button type="button" class="icon" title={$t("Следующее совпадение")} aria-label={$t("Следующее совпадение")} onclick={() => findMatch()}><ArrowDown size={16}/></button><button type="button" class="secondary" onclick={() => findMatch(false,true)}>{$t("Заменить")}</button><button type="button" class="secondary" onclick={() => findMatch(false,true,true)}>{$t("Заменить все")}</button></div>
      {:else if modal === 'goto'}
        {@render formField(`Страница от 1 до ${layout.pages.length}`,'page','number')}
      {:else if modal === 'template'}
        {@render formField('Название шаблона','name')}
      {:else if modal === 'figure'}
        <label class="field"><span>{$t("Рисунок")}</span><select bind:value={form.target}><option value="">{$t("Выберите рисунок")}</option>{#each availableFigures() as figure}<option value={figure.id}>{figure.name}</option>{/each}</select></label>
      {:else if modal === 'export'}
        <p class="dialog-context"><FileText size={16}/> {report.title} <span>{layout.pages.length}{$t(" стр.")}</span></p>
        <label class="field"><span>{$t("Страницы")}</span><select bind:value={exportSetup.mode}><option value="all">{$t("Все страницы")}</option><option value="current">{$t("Текущая страница (")}{current + 1})</option><option value="selected">{$t("Выбранные страницы (")}{selected.length})</option><option value="range">{$t("Диапазон")}</option></select></label>
        {#if exportSetup.mode === 'range'}<label class="field"><span>{$t("Диапазон страниц")}</span><input bind:value={exportSetup.range} placeholder="1–3, 5, 8–12"/></label>{/if}
        <div class="grid-two"><label class="field"><span>{$t("Формат")}</span><select bind:value={exportSetup.format}><option value="document">{$t("Как в документе")}</option>{#each Object.keys(formats) as format}<option value={format}>{format === 'Custom' ? $t("Свой размер из настроек листа") : format}</option>{/each}</select></label><label class="field"><span>{$t("Качество")}</span><select bind:value={exportSetup.quality}><option value="high">{$t("Высокое")}</option><option value="standard">{$t("Стандартное")}</option></select></label></div>
        <div class="grid-two export-options">{#each [['background','Фоны и водяные знаки'],['numbers','Номера страниц'],['footnotes','Сноски'],['links','Гиперссылки'],['bookmarks','Закладки PDF'],['metadata','Метаданные']] as [key,label]}<label class="check"><input type="checkbox" checked={Boolean(exportSetup[key as keyof ExportSettings])} onchange={event => {Object.assign(exportSetup,{[key]:event.currentTarget.checked}); issue = []}}/>{$t(label)}</label>{/each}</div>
        {#if issue.length}<div class="export-issues" role="alert"><strong>{$t("Перед экспортом")}</strong>{#each issue as problem}<p>{$t(problem.text)}{#if problem.page !== undefined}<button type="button" onclick={() => {closeModal(); goTo(problem.page!)}}>{$t("Страница ")}{problem.page + 1} <ArrowRight size={13}/></button>{/if}</p>{/each}</div>{/if}
      {/if}
      {#if formError}<p class="form-feedback" role="status">{$t(formError)}</p>{/if}
      <footer class="dialog-footer"><button type="button" class="secondary" disabled={exportBusy} onclick={closeModal}>{modal === 'search' ? $t("Закрыть") : $t("Отмена")}</button>{#if modal !== 'search'}<button class="primary" class:danger={modal === 'delete'} disabled={exportBusy}>{exportBusy ? $t("Подготовка PDF…") : modal === 'export' ? $t("Сохранить PDF") : modal === 'new' ? $t("Создать отчёт") : modal === 'goto' ? $t("Перейти") : modal === 'delete' ? $t("Удалить") : $t("Сохранить")}</button>{/if}</footer>
    </form>
  </Dialog>
{/if}
