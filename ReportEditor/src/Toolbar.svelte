<script lang="ts">
  // Localized interface
  import { translator as t } from './i18n';

  import { AlignLeft, AlignCenter, AlignRight, AlignJustify, Bold, ChevronDown, Eraser, Highlighter, ImagePlus, Italic, Link2, List, ListOrdered, MoreHorizontal, Paintbrush, Plus, Redo2, Strikethrough, Subscript, Superscript, Type, Underline, Undo2 } from '@lucide/svelte'
  import type { Editor } from '@tiptap/core'
  import { paperStyles, fontSizes } from './model'
  import type { Report } from './model'
  import { insertions } from './toolbar'

  let { editor, report, revision, fonts, favorites, favoriteStyles, recentColors, applyStyle, insert, action } : {
    editor: Editor | undefined; report: Report; revision: number; fonts: string[]; favorites: string[]; favoriteStyles: string[]; recentColors: string[];
    applyStyle: (name: string) => void; insert: (name: string) => void; action: (name: string, value?: string) => void;
  } = $props()

  let mark = $derived.by(() => { void revision; return editor?.getAttributes('textStyle') ?? {} })
  let style = $derived.by(() => {
    void revision
    if (!editor) return 'body'
    const name = editor.getAttributes('heading').styleId || editor.getAttributes('paragraph').styleId
    return name || (editor.isActive('heading') ? `h${editor.getAttributes('heading').level}` : editor.isActive('blockquote') ? 'quote' : 'body')
  })
  let choices = $derived({ ...paperStyles, ...report.styles })
  const noBlur = (event: MouseEvent) => event.preventDefault()

  function active(name: string) { void revision; return editor?.isActive(name) ?? false }
  function align(value: string) { editor?.chain().focus().setTextAlign(value).run() }
  function chosen(event: MouseEvent, callback: () => void) {
    const closest = (event.currentTarget as HTMLElement).closest('details')
    if (closest) closest.open = false
    callback()
  }
  function setFont(event: Event) {
    const value = (event.currentTarget as HTMLInputElement).value.trim()
    if (fonts.includes(value)) editor?.chain().focus().setFontFamily(value).run()
    else if (!value) editor?.chain().focus().unsetFontFamily().run()
  }
  function size(event: Event) {
    const value = parseFloat((event.currentTarget as HTMLInputElement).value)
    if (Number.isFinite(value) && value >= 4 && value <= 144) editor?.chain().focus().setFontSize(`${value}pt`).run()
  }
</script>

<div class="toolbar" aria-label={$t("Форматирование")}>
  <div class="tool-group history-tools">
    <button class="icon" title={$t("Отменить (Ctrl+Z)")} aria-label={$t("Отменить")} onmousedown={noBlur} onclick={() => editor?.chain().focus().undo().run()}><Undo2 size={16}/></button>
    <button class="icon" title={$t("Повторить (Ctrl+Y)")} aria-label={$t("Повторить")} onmousedown={noBlur} onclick={() => editor?.chain().focus().redo().run()}><Redo2 size={16}/></button>
  </div>
  <div class="tool-group typography-tools">
    <select class="tool-select style-select" aria-label={$t("Стиль абзаца")} value={style} onchange={event => applyStyle(event.currentTarget.value)}>
      {#each Object.entries(choices).sort(([a],[b]) => Number(favoriteStyles.includes(b)) - Number(favoriteStyles.includes(a))) as [key, choice]}<option value={key}>{report.styles[key] ? choice.name : $t(choice.name)}</option>{/each}
    </select>
    <input class="font-field" aria-label={$t("Шрифт")} title={$t("Выбрать шрифт")} list="available-fonts" value={mark.fontFamily ?? ''} placeholder={choices[style]?.font ?? 'Шрифт'} onchange={setFont} />
    <datalist id="available-fonts">{#each [...new Set([...favorites, ...fonts])] as font}<option value={font}></option>{/each}</datalist>
    <input class="size-field" aria-label={$t("Размер, пт")} title={$t("Размер в пунктах")} list="font-sizes" value={mark.fontSize ? parseFloat(mark.fontSize) : ''} placeholder={String(choices[style]?.size ?? 11)} onchange={size} />
    <datalist id="font-sizes">{#each fontSizes as points}<option value={points}></option>{/each}</datalist>
  </div>
  <div class="tool-group">
    <button class:pressed={active('bold')} class="icon" title={$t("Полужирный (Ctrl+B)")} aria-label={$t("Полужирный")} onmousedown={noBlur} onclick={() => editor?.chain().focus().toggleBold().run()}><Bold size={15}/></button>
    <button class:pressed={active('italic')} class="icon" title={$t("Курсив (Ctrl+I)")} aria-label={$t("Курсив")} onmousedown={noBlur} onclick={() => editor?.chain().focus().toggleItalic().run()}><Italic size={15}/></button>
    <button class:pressed={active('underline')} class="icon" title={$t("Подчёркивание (Ctrl+U)")} aria-label={$t("Подчёркивание")} onmousedown={noBlur} onclick={() => editor?.chain().focus().toggleUnderline().run()}><Underline size={15}/></button>
    <label class="color-tool" title={$t("Цвет текста")}><Type size={15}/><input aria-label={$t("Цвет текста")} type="color" value={mark.color || '#191c22'} onchange={event => action('text-color',event.currentTarget.value)} /></label>
    <details class="drop"><summary class="icon" title={$t("Другие параметры текста")} aria-label={$t("Другие параметры текста")}><MoreHorizontal size={17}/></summary>
      <div class="drop-menu">
        <button onclick={(event) => chosen(event, () => editor?.chain().focus().toggleStrike().run())}><Strikethrough size={15}/>{$t(" Зачёркивание")}</button>
        <button onclick={(event) => chosen(event, () => editor?.chain().focus().toggleSuperscript().run())}><Superscript size={15}/>{$t(" Верхний индекс")}</button>
        <button onclick={(event) => chosen(event, () => editor?.chain().focus().toggleSubscript().run())}><Subscript size={15}/>{$t(" Нижний индекс")}</button>
        <label class="menu-field"><Highlighter size={15}/>{$t(" Цвет выделения")}<input aria-label={$t("Цвет выделения")} type="color" value="#f6e7a0" onchange={event => action('highlight-color',event.currentTarget.value)} /></label>
        <button onclick={(event) => chosen(event, () => editor?.chain().focus().unsetHighlight().run())}><Highlighter size={15}/>{$t(" Убрать выделение")}</button>
        <div class="menu-field color-palette" aria-label={$t("Палитра цвета текста")}>{#each [...new Set([...recentColors,'#191c22','#5c626d','#96332f','#435d7b','#247356','#8a5c25'])].slice(0,10) as color}<button title={$t("Цвет текста {0}", color)} aria-label={$t("Цвет текста {0}", color)} style:--swatch={color} onclick={event => chosen(event, () => action('text-color',color))}></button>{/each}</div>
        <label class="menu-field">{$t("Межбуквенный интервал")}<input aria-label={$t("Межбуквенный интервал")} type="number" value={mark.letterSpacing ?? 0} min="-5" max="20" step="0.1" onchange={event => editor?.chain().focus().setMark('textStyle', { letterSpacing: event.currentTarget.valueAsNumber }).run()} /></label>
        <button onclick={(event) => chosen(event, () => editor?.chain().focus().unsetAllMarks().clearNodes().run())}><Eraser size={15}/>{$t(" Очистить форматирование")}</button>
        <button onclick={(event) => chosen(event, () => action('copy-format'))}><Paintbrush size={15}/>{$t(" Скопировать оформление")}</button>
        <button onclick={(event) => chosen(event, () => action('apply-format'))}><Paintbrush size={15}/>{$t(" Применить оформление")}</button>
      </div>
    </details>
  </div>
  <div class="tool-group paragraph-tools">
    <details class="drop"><summary class="icon" title={$t("Выравнивание")} aria-label={$t("Выравнивание")}><AlignLeft size={16}/></summary>
      <div class="drop-menu"><button onclick={event => chosen(event, () => align('left'))}><AlignLeft size={15}/>{$t(" Слева")}</button><button onclick={event => chosen(event, () => align('center'))}><AlignCenter size={15}/>{$t(" По центру")}</button><button onclick={event => chosen(event, () => align('right'))}><AlignRight size={15}/>{$t(" Справа")}</button><button onclick={event => chosen(event, () => align('justify'))}><AlignJustify size={15}/>{$t(" По ширине")}</button></div>
    </details>
    <button class="icon" class:pressed={active('bulletList')} title={$t("Маркированный список")} aria-label={$t("Маркированный список")} onmousedown={noBlur} onclick={() => editor?.chain().focus().toggleBulletList().run()}><List size={16}/></button>
    <button class="icon" class:pressed={active('orderedList')} title={$t("Нумерованный список")} aria-label={$t("Нумерованный список")} onmousedown={noBlur} onclick={() => editor?.chain().focus().toggleOrderedList().run()}><ListOrdered size={16}/></button>
  </div>
  <div class="tool-group insert-tools">
    <button class="icon" title={$t("Ссылка (Ctrl+K)")} aria-label={$t("Ссылка")} onmousedown={noBlur} onclick={() => action('link')}><Link2 size={16}/></button>
    <button class="icon" title={$t("Вставить изображение")} aria-label={$t("Вставить изображение")} onmousedown={noBlur} onclick={() => insert('image')}><ImagePlus size={16}/></button>
    <details class="drop"><summary class="text-button" title={$t("Вставка")}><Plus size={15}/> <span>{$t("Вставка")}</span><ChevronDown size={12}/></summary>
      <div class="drop-menu insert-menu">{#each insertions as item}<button onclick={event => chosen(event, () => insert(item.id))}>{$t(item.label)}</button>{/each}</div>
    </details>
  </div>
</div>
