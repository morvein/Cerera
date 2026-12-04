<script lang="ts">
  // Localized interface
  import { translator as t } from './i18n';

  import { ExternalLink, FileImage, Plus, X } from '@lucide/svelte'
  import type { Editor } from '@tiptap/core'
  import { blockAt } from './editor'
  import { assetUrl, cssFont, formats, numeric, paperStyles, sourceTypes } from './model'
  import type { Background, PageSettings, Report } from './model'
  import type { Template } from './desktop'

  type Tab = 'page' | 'block' | 'styles' | 'sources'
  type Scope = 'all' | 'current' | 'selected' | 'section' | 'body'
  let { editor, revision, report, page, templates, fonts, favorites, favoriteStyles, tab, scope, selectTab, selectScope, changePage, changeBackground, changeBlock, action, close } : {
    editor: Editor | undefined; revision: number; report: Report; page: PageSettings; templates: Template[];
    fonts: string[]; favorites: string[]; favoriteStyles: string[]; tab: Tab; scope: Scope;
    selectTab: (value: Tab) => void; selectScope: (value: Scope) => void;
    changePage: (change: Partial<PageSettings>) => void; changeBackground: (change: Partial<Background>) => void;
    changeBlock: (change: Record<string, unknown>) => void; action: (action: string, value?: string) => void; close: () => void;
  } = $props()
  const tabs = [{ id: 'page', name: 'Лист' }, { id: 'block', name: 'Блок' }, { id: 'styles', name: 'Стили' }, { id: 'sources', name: 'Источники' }] as const
  const blockNames: Record<string,string> = { paragraph: 'Абзац', heading: 'Заголовок', blockquote: 'Цитата', imageBlock: 'Изображение', table: 'Таблица', horizontalRule: 'Разделитель', analysisBlock: 'Аналитический блок', directoryBlock: 'Оглавление или список источников', pageBreak: 'Разрыв страницы', inlineImage: 'Изображение в строке' }
  let fontQuery = $state('')
  let block = $derived.by(() => { void revision; return editor && blockAt(editor) })
  let attrs = $derived(block?.node.attrs ?? {})
  let kind = $derived(block?.node.type.name ?? '')
  let bg = $derived(page.background)
  let displayedFonts = $derived([...new Set([...favorites, ...fonts])].filter(font => font.toLocaleLowerCase().includes(fontQuery.toLocaleLowerCase())))
</script>

{#snippet numberField(label: string, value: number, min: number, max: number, step: number, change: (value: number) => void)}
  <label class="field compact"><span>{$t(label)}</span><input type="number" {min} {max} {step} {value} onchange={event => change(numeric(event.currentTarget.value, value, min, max))}/></label>
{/snippet}
{#snippet textField(label: string, value: string, change: (value: string) => void, placeholder = '')}
  <label class="field compact"><span>{$t(label)}</span><input type="text" {value} placeholder={$t(placeholder)} onchange={event => change(event.currentTarget.value)}/></label>
{/snippet}
{#snippet checkField(label: string, checked: boolean, change: (value: boolean) => void)}
  <label class="check"><input type="checkbox" {checked} onchange={event => change(event.currentTarget.checked)}/>{$t(label)}</label>
{/snippet}
{#snippet colorField(label: string, value: string, change: (value: string) => void)}
  <label class="check color-field"><span>{$t(label)}</span><input type="color" {value} onchange={event => change(event.currentTarget.value)}/></label>
{/snippet}
{#snippet fontField(label: string, value: string, change: (value: string) => void)}
  <label class="field compact"><span>{$t(label)}</span><input list="available-fonts" {value} onchange={event => change(event.currentTarget.value)}/></label>
{/snippet}

<aside class="inspector" aria-label={$t("Свойства")}>
  <div class="panel-heading"><h2>{$t("Свойства")}</h2><button class="icon" aria-label={$t("Закрыть свойства")} onclick={close}><X size={16}/></button></div>
  <nav class="inspector-tabs" aria-label={$t("Разделы свойств")}>{#each tabs as item}<button class:current={tab === item.id} onclick={() => selectTab(item.id)}>{$t(item.name)}</button>{/each}</nav>
  <div class="inspector-content">
    {#if tab === 'page'}
      <div class="panel-group">
        <label class="field compact"><span>{$t("Область применения")}</span><select value={scope} onchange={event => selectScope(event.currentTarget.value as Scope)}><option value="all">{$t("Весь документ")}</option><option value="current">{$t("Текущая страница")}</option><option value="selected">{$t("Выбранные страницы")}</option><option value="section">{$t("Текущий раздел")}</option><option value="body">{$t("Все страницы, кроме первой")}</option></select></label>
        {#if scope === 'all' || scope === 'section'}
          <div class="grid-two"><label class="field compact"><span>{$t("Формат")}</span><select value={page.format} onchange={event => changePage({format: event.currentTarget.value as PageSettings['format']})}>{#each Object.keys(formats) as format}<option value={format}>{format === 'Custom' ? $t("Свой") : format}</option>{/each}</select></label>
          <label class="field compact"><span>{$t("Ориентация")}</span><select value={String(page.landscape)} onchange={event => changePage({landscape: event.currentTarget.value === 'true'})}><option value="false">{$t("Книжная")}</option><option value="true">{$t("Альбомная")}</option></select></label></div>
          {#if page.format === 'Custom'}<div class="grid-two">{@render numberField('Ширина, мм', page.width, 75, 600, .1, width => changePage({ width }))}{@render numberField('Высота, мм', page.height, 75, 600, .1, height => changePage({ height }))}</div>{/if}
          <h3>{$t("Поля, мм")}</h3>
          <div class="grid-two">{#each [['Сверху','top'],['Снизу','bottom'],['Слева','left'],['Справа','right']] as [label,key]}{@render numberField(label, Number(page[key as keyof PageSettings]), 5, 390, 1, value => changePage({ [key]: value }))}{/each}</div>
        {/if}
      </div>
      <div class="panel-group">
        <h3>{$t("Фон и водяной знак")}</h3>
        {@render checkField('Зафиксировать фон', bg.locked, locked => changeBackground({locked}))}
        <fieldset class="unframed" disabled={bg.locked}>
          {@render colorField('Цвет листа', bg.color, color => changeBackground({ color }))}
          {#if bg.asset}<div class="background-sample" style:background-image={$t("url({0})", assetUrl(bg.asset))} aria-label={$t("Образец фона")}></div>{/if}
          <div class="button-row"><button class="secondary" onclick={() => action('background')}><FileImage size={15}/> {bg.asset ? $t("Заменить фон") : $t("Загрузить фон")}</button>{#if bg.asset}<button class="icon" aria-label={$t("Удалить фон")} onclick={() => changeBackground({asset:''})}><X size={15}/></button>{/if}</div>
          {#if bg.asset}
            <label class="field compact"><span>{$t("Масштабирование")}</span><select value={bg.fit} onchange={event => changeBackground({fit: event.currentTarget.value as Background['fit']})}><option value="cover">{$t("Заполнить лист")}</option><option value="contain">{$t("Вписать")}</option><option value="stretch">{$t("Растянуть")}</option><option value="center">{$t("Без масштабирования")}</option></select></label>
            {@render numberField('Непрозрачность, %', Math.round(bg.opacity * 100), 0, 100, 1, value => changeBackground({ opacity:value / 100 }))}
            <div class="grid-two">{@render numberField('По X, %', bg.x, 0, 100, 1, x => changeBackground({x}))}{@render numberField('По Y, %', bg.y, 0, 100, 1, y => changeBackground({y}))}</div>
          {/if}
          {@render textField('Текст водяного знака', bg.watermark, watermark => changeBackground({watermark}))}
          <div class="button-row"><button class="secondary" onclick={() => action('watermark')}><FileImage size={14}/>{$t(" Графический знак")}</button>{#if bg.watermarkAsset}<button class="icon" aria-label={$t("Удалить графический знак")} onclick={() => changeBackground({watermarkAsset:''})}><X size={14}/></button>{/if}</div>
        </fieldset>
      </div>
      {#if scope === 'all' || scope === 'section'}
        <details class="panel-group disclosure"><summary>{$t("Колонтитулы")}</summary>
          {@render textField('Верхний', page.header, header => changePage({header}), '{title} · {date}')}
          {@render textField('Нижний', page.footer, footer => changePage({footer}), 'Например, для служебного пользования')}
          <p class="field-hint">{$t("Поля подстановки ")}{$t("{title}")}, {$t("{date}")}, {$t("{page}")}, {$t("{total}")}.</p>
          <div class="button-row"><button class="secondary" onclick={() => action('logo')}><FileImage size={14}/>{$t(" Логотип")}</button>{#if page.headerLogo}<button class="icon" aria-label={$t("Удалить логотип")} onclick={() => changePage({headerLogo:''})}><X size={14}/></button>{/if}</div>
          <label class="field compact"><span>{$t("Номера страниц")}</span><select value={page.numbering} onchange={event => changePage({numbering:event.currentTarget.value as PageSettings['numbering']})}><option value="">{$t("Скрыть")}</option><option value={'{page}'}>13</option><option value={'Стр. {page}'}>{$t("Стр. 13")}</option><option value={'{page} / {total}'}>13 / 28</option><option value={'Стр. {page} из {total}'}>{$t("Стр. 13 из 28")}</option></select></label>
          <div class="grid-two">{#each [['Верхний','headerAlign'],['Нижний','footerAlign']] as [label,key]}<label class="field compact"><span>{$t(label)}</span><select value={page[key as 'headerAlign']} onchange={event => changePage({[key]:event.currentTarget.value})}><option value="left">{$t("Слева")}</option><option value="center">{$t("По центру")}</option><option value="right">{$t("Справа")}</option></select></label>{/each}</div>
          {@render fontField('Шрифт', page.chromeFont, chromeFont => changePage({chromeFont}))}
          <div class="grid-two">{@render numberField('Размер, пт', page.chromeSize, 6, 32, .5, chromeSize => changePage({chromeSize}))}{@render numberField('Отступ, мм', page.chromeInset, 1, 30, 1, chromeInset => changePage({chromeInset}))}</div>
          {@render colorField('Цвет', page.chromeColor, chromeColor => changePage({chromeColor}))}
          {@render checkField('Скрыть на первой странице', page.hideCover, hideCover => changePage({hideCover}))}
          {@render checkField('Начать нумерацию со второй', page.restartAtBody, restartAtBody => changePage({restartAtBody}))}
        </details>
        <details class="panel-group disclosure"><summary>{$t("Сноски")}</summary>
          {@render checkField('Нумерация с начала раздела', page.footnoteRestart, footnoteRestart => changePage({footnoteRestart}))}
          <div class="grid-two">{@render numberField('Размер, пт', page.noteSize, 6, 18, .5, noteSize => changePage({noteSize}))}{@render numberField('Интервал, px', page.noteGap, 1, 24, .5, noteGap => changePage({noteGap}))}{@render numberField('Длина линии, %', page.noteLine, 5, 100, 1, noteLine => changePage({noteLine}))}{@render numberField('Толщина, px', page.noteThickness, 0, 6, .5, noteThickness => changePage({noteThickness}))}</div>
          {@render colorField('Цвет сносок', page.noteColor, noteColor => changePage({noteColor}))}
        </details>
        <details class="panel-group disclosure"><summary>{$t("Шаблоны листа")}</summary>
          {#each templates.filter(item => item.kind === 'page') as item}
            <div class="button-row"><button class="secondary fill" onclick={() => action('page-template-apply', item.id)}>{$t(item.name)}</button><button class="icon" aria-label={$t("Удалить шаблон {0}", $t(item.name))} onclick={() => action('template-remove', item.id)}><X size={14}/></button></div>
          {/each}
          <button class="secondary" onclick={() => action('page-template-save')}><Plus size={14}/>{$t(" Сохранить шаблон листа")}</button>
        </details>
      {/if}
    {:else if tab === 'block'}
      {#if !block}<p class="panel-empty">{$t("Установите курсор в блок или выберите элемент.")}</p>{:else}
        <div class="panel-group"><h3>{$t(blockNames[kind] ?? 'Блок')}</h3>
          {#if 'keepTogether' in attrs}{@render checkField('Не разрывать между страницами', attrs.keepTogether ?? kind !== 'table', keepTogether => changeBlock({keepTogether}))}{/if}
          {#if 'keepNext' in attrs}{@render checkField('Сохранять со следующим', attrs.keepNext ?? kind === 'heading', keepNext => changeBlock({keepNext}))}{/if}
          {#if kind === 'pageBreak'}<button class="secondary" onclick={() => action('remove-break')}>{$t("Удалить разрыв")}</button>{/if}
          {#if ['paragraph','heading','blockquote'].includes(kind)}
            <div class="grid-two">{@render numberField('Межстрочный', attrs.line ?? 1.48, .8, 4, .05, line => changeBlock({line}))}{@render numberField('Первая строка, мм', attrs.indent ?? 0, -10, 90, .5, indent => changeBlock({indent}))}{@render numberField('Слева, мм', attrs.left ?? 0, 0, 100, .5, left => changeBlock({left}))}{@render numberField('Справа, мм', attrs.right ?? 0, 0, 100, .5, right => changeBlock({right}))}{@render numberField('До, пт', attrs.before ?? 0, 0, 150, .5, before => changeBlock({before}))}{@render numberField('После, пт', attrs.after ?? 8, 0, 150, .5, after => changeBlock({after}))}</div>
          {/if}
          {#if ['blockquote','horizontalRule'].includes(kind)}
            {@render colorField('Цвет линии', attrs.lineColor ?? '#8c929d', lineColor => changeBlock({lineColor}))}
            {@render numberField('Толщина линии, px', attrs.thickness ?? 1, 1, 16, .5, thickness => changeBlock({thickness}))}
            <label class="field compact"><span>{$t("Стиль линии")}</span><select value={attrs.ruleKind} onchange={event => changeBlock({ruleKind:event.currentTarget.value})}><option value="solid">{$t("Сплошная")}</option><option value="dashed">{$t("Пунктирная")}</option><option value="double">{$t("Двойная")}</option></select></label>
            {#if kind === 'horizontalRule'}
              {#if attrs.verticalRule}{@render numberField('Длина, px', attrs.ruleHeight ?? 48, 10, 400, 1, ruleHeight => changeBlock({ruleHeight}))}{:else}{@render numberField('Длина, %', attrs.ruleWidth ?? 100, 5, 100, 1, ruleWidth => changeBlock({ruleWidth}))}{/if}
              <label class="field compact"><span>{$t("Выравнивание")}</span><select value={attrs.ruleAlign} onchange={event => changeBlock({ruleAlign:event.currentTarget.value})}><option value="left">{$t("Слева")}</option><option value="center">{$t("По центру")}</option><option value="right">{$t("Справа")}</option></select></label>
            {:else}
              {@render fontField('Шрифт цитаты', attrs.quoteFont ?? '', quoteFont => changeBlock({quoteFont}))}
              {@render numberField('Размер цитаты, пт', attrs.quoteSize ?? 10.5, 6, 96, .5, quoteSize => changeBlock({quoteSize}))}
              {@render colorField('Цвет цитаты', attrs.quoteColor || '#454952', quoteColor => changeBlock({quoteColor}))}
              {@render checkField('Курсив', attrs.quoteItalic, quoteItalic => changeBlock({quoteItalic}))}
              <label class="field compact"><span>{$t("Источник цитаты")}</span><select value={attrs.quoteSource} onchange={event => changeBlock({quoteSource:event.currentTarget.value})}><option value="">{$t("Без источника")}</option>{#each report.sources as source}<option value={source.id}>{source.title}</option>{/each}</select></label>
            {/if}
          {/if}
          {#if kind === 'imageBlock' || kind === 'inlineImage'}
            {@render numberField(kind === 'imageBlock' ? 'Ширина, %' : 'Ширина, px', attrs.width, 5, kind === 'imageBlock' ? 100 : 1000, 1, width => changeBlock({width}))}
            {#if kind === 'imageBlock'}
              {@render numberField('Высота, px (0 — авто)', attrs.height, 0, 1500, 1, height => changeBlock({height}))}
              <label class="field compact"><span>{$t("Выравнивание")}</span><select value={attrs.align} onchange={event => changeBlock({align:event.currentTarget.value})}><option value="left">{$t("Слева")}</option><option value="center">{$t("По центру")}</option><option value="right">{$t("Справа")}</option></select></label>
              {@render checkField('Сохранять пропорции', attrs.proportional, proportional => changeBlock({proportional}))}
              {@render checkField('Обрезать по рамке', attrs.crop, crop => changeBlock({crop}))}
              {@render numberField('Поворот, °', attrs.rotation, -360, 360, 90, rotation => changeBlock({rotation}))}
              <div class="grid-two">{@render numberField('Скругление, px', attrs.radius, 0, 80, 1, radius => changeBlock({radius}))}{@render numberField('Рамка, px', attrs.border, 0, 12, 1, border => changeBlock({border}))}</div>
              {@render numberField('Непрозрачность, %', Math.round(attrs.opacity * 100), 0, 100, 1, value => changeBlock({opacity:value / 100}))}
              {@render textField('Подпись', attrs.caption, caption => changeBlock({caption}))}
              {#if attrs.asset2}{@render textField('Вторая подпись', attrs.caption2, caption2 => changeBlock({caption2}))}{/if}
              {@render checkField('Автоматический номер', attrs.numbered, numbered => changeBlock({numbered}))}
              <button class="secondary" onclick={() => action('figure-reference')}>{$t("Вставить ссылку на рисунок")}</button>
            {/if}
            <button class="secondary" onclick={() => action('original-image')}>{$t("Сохранить оригинал")}</button>
            <button class="secondary" onclick={() => action('clean-image')}>{$t("Сохранить PNG без метаданных")}</button>
          {/if}
          {#if kind === 'table'}
            <div class="table-controls">{#each [['row-add','Добавить строку'],['col-add','Добавить столбец'],['row-remove','Удалить строку'],['col-remove','Удалить столбец'],['cell-merge','Объединить ячейки'],['cell-split','Разделить ячейку'],['header-row','Строка заголовка'],['table-remove','Удалить таблицу']] as [key,label]}<button class="secondary" onclick={() => action(key)}>{$t(label)}</button>{/each}</div>
            {@render colorField('Фон ячейки', '#ffffff', color => action('cell-color', color))}
          {/if}
          {#if kind === 'analysisBlock'}
            {@render textField('Номер или дата', attrs.label, label => changeBlock({label}))}
            <label class="field compact"><span>{$t("Источник")}</span><select value={attrs.source} onchange={event => changeBlock({source:event.currentTarget.value})}><option value="">{$t("Без источника")}</option>{#each report.sources as source}<option value={source.id}>{source.title}</option>{/each}</select></label>
            <div class="button-row"><button class="secondary" onclick={() => action('analysis-image')}>{$t("Иллюстрация")}</button>{#if attrs.asset}<button class="icon" aria-label={$t("Удалить иллюстрацию")} onclick={() => changeBlock({asset:''})}><X size={14}/></button>{/if}</div>
          {/if}
          {#if kind === 'directoryBlock'}
            {@render textField('Заголовок', attrs.title, title => changeBlock({title}))}
            {#if attrs.kind === 'toc'}{@render numberField('Глубина', attrs.depth, 1, 4, 1, depth => changeBlock({depth}))}{@render checkField('Линия из точек', attrs.dots, dots => changeBlock({dots}))}{/if}
          {/if}
        </div>
      {/if}
    {:else if tab === 'styles'}
      <div class="panel-group"><h3>{$t("Стили документа")}</h3>
        <button class="secondary" onclick={() => action('style-edit','')}><Plus size={14}/>{$t(" Создать стиль")}</button>
        <div class="style-list">{#each Object.entries({ ...paperStyles, ...report.styles }) as [key,style]}<div class="font-line"><button style:font-family={cssFont(style.font)} onclick={() => action('style-edit',key)}>{$t(style.name)}</button><button class="icon star" aria-label={`${$t(favoriteStyles.includes(key) ? 'Убрать из избранного' : 'В избранное')} ${report.styles[key] ? style.name : $t(style.name)}`} class:pressed={favoriteStyles.includes(key)} onclick={() => action('style-favorite',key)}>{favoriteStyles.includes(key) ? '★' : '☆'}</button></div>{/each}</div>
      </div>
      <div class="panel-group"><h3>{$t("Библиотека шрифтов")}</h3>
        <button class="secondary" onclick={() => action('font-import')}><Plus size={14}/>{$t(" Добавить TTF / OTF")}</button>
        <label class="field compact"><span>{$t("Поиск шрифта")}</span><input bind:value={fontQuery} placeholder={$t("Название семейства")}/></label>
        <div class="font-list">{#each displayedFonts as font}<div class="font-line"><button title={$t("Применить {0}", font)} style:font-family={cssFont(font)} onclick={() => action('font-apply',font)}>{font}<small>{$t("Аа Бб Aa")}</small></button><button class="icon star" aria-label={`${$t(favorites.includes(font) ? 'Убрать' : 'В избранное')} ${font}`} class:pressed={favorites.includes(font)} onclick={() => action('font-favorite',font)}>{favorites.includes(font) ? '★' : '☆'}</button></div>{/each}</div>
      </div>
    {:else}
      <div class="panel-group"><button class="secondary" onclick={() => action('source-edit','')}><Plus size={14}/>{$t(" Добавить источник")}</button>
        {#if !report.sources.length}<p class="panel-empty">{$t("Источник можно привязать к сноске, цитате или доказательству.")}</p>{/if}
        {#each report.sources as source, index (source.id)}
          <div class="source-card"><button class="source-title" onclick={() => action('source-edit',source.id)}>{index + 1}. {source.title}</button><small>{$t(source.type || sourceTypes[0])}</small><div class="button-row"><button class="secondary" onclick={() => action('source-insert',source.id)}>{$t("Вставить ссылку")}</button>{#if source.url}<button class="icon" title={$t("Открыть источник")} aria-label={$t("Открыть источник")} onclick={() => action('source-open',source.id)}><ExternalLink size={15}/></button>{/if}</div></div>
        {/each}
      </div>
    {/if}
  </div>
</aside>
