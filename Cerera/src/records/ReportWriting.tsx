// Localized interface
import { t, useLanguage } from "../i18n";
import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { BetweenHorizontalStart, Bold, ChevronDown, FilePlus2, ImagePlus, Italic, Link2, List, ListOrdered, Quote, Redo2, Underline, Undo2 } from 'lucide-react';
import { Editor, Extension, Node, type JSONContent } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { Fragment } from '@tiptap/pm/model';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import { canSplit } from '@tiptap/pm/transform';
import StarterKit from '@tiptap/starter-kit';
import '../../desktop/report-style.css';
import { api, errorText } from '../api';
import { imageBlob, parseBoardLink, uploads } from '../graph/media';
import type { BoardFile } from '../graph/model';
import { Dialog, ErrorMessage } from '../ui';
import { writingStyles } from './reportWritingModel';
import type { DocumentLayout } from './types';
import './report-writing.css';
import { writingTables } from './WritingTables';
import { addRowAfter, deleteRow } from '@tiptap/pm/tables';

const NormalAfterHeading = Extension.create({
  name: 'normalAfterHeading', priority: 1100,
  addKeyboardShortcuts() {
    return { Enter: () => {
      const { state, view } = this.editor;
      const { $from, $to } = state.selection;
      if ($from.parent.type.name !== 'heading' || !$from.sameParent($to)) return false;
      if (!$from.parent.content.size) return this.editor.commands.setParagraph();
      const transaction = state.tr.deleteSelection();
      const position = transaction.selection.from;
      const paragraph = state.schema.nodes.paragraph;
      const next = [{ type: paragraph }];
      if (!canSplit(transaction.doc, position, 1, next)) return false;
      transaction.split(position, 1, next);
      transaction.setSelection(TextSelection.create(transaction.doc, position + 2)).setStoredMarks([]);
      view.dispatch(transaction.scrollIntoView());
      return true;
    } };
  },
});

const PageBreak = Node.create({
  name: 'pageBreak', group: 'block', atom: true, selectable: true,
  renderHTML: () => ['div', { class: 'writing-page-break', 'data-report-page-break': '' }],
  parseHTML: () => [{ tag: 'div[data-report-page-break]' }],
  addNodeView: () => () => {
    const dom = document.createElement('div');
    dom.className = 'writing-page-break';
    dom.dataset.reportPageBreak = '';
    dom.contentEditable = 'false';
    dom.setAttribute('aria-hidden', 'true');
    return { dom, ignoreMutation: () => true };
  },
});

function reportImage(caseId: string) {
  return Node.create({
    name: 'reportImage', group: 'block', atom: true, selectable: true, draggable: true,
    addAttributes: () => ({ asset: { default: '' }, width: { default: 74 }, alt: { default: '' } }),
    renderHTML: ({ node }) => ['figure', { 'data-report-image': node.attrs.asset, 'data-width': node.attrs.width, 'data-alt': node.attrs.alt }],
    parseHTML: () => [{ tag: 'figure[data-report-image]', getAttrs: (element) => {
      const asset = element.getAttribute('data-report-image');
      return asset && /^[\w-]{1,64}$/.test(asset) ? { asset, width: boundedPercent(Number(element.getAttribute('data-width')) || 74), alt: (element.getAttribute('data-alt') ?? '').slice(0, 240) } : false;
    } }],
    addNodeView() {
      return ({ node, editor, getPos }) => {
        const dom = document.createElement('figure');
        dom.className = 'writing-image';
        dom.contentEditable = 'false';
        const img = document.createElement('img');
        img.draggable = false;
        const message = document.createElement('span');
        message.className = 'writing-image-message';
        message.textContent = t('Loading image…');
        const grip = document.createElement('button');
        grip.type = 'button';
        grip.className = 'writing-image-grip';
        grip.title = 'Resize image';
        grip.setAttribute('aria-label', 'Resize image');
        dom.append(img, message, grip);
        let current = node, url: string | undefined, alive = true;
        let resize: { pointer: number; x: number; y: number; width: number; height: number; percent: number; next: number } | null = null;
        function sync() { dom.style.width = `${current.attrs.width}%`; img.alt = current.attrs.alt; }
        function commit(width: number) {
          const pos = getPos();
          if (typeof pos !== 'number' || editor.isDestroyed || current.attrs.width === width) return;
          editor.view.dispatch(closeHistory(editor.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, width })));
        }
        img.hidden = true;
        img.onload = () => { img.hidden = false; message.hidden = true; };
        img.onerror = () => { img.hidden = true; message.hidden = false; message.textContent = t('Image unavailable'); };
        void api.getBoardFile(caseId, node.attrs.asset).then((file) => {
          if (alive) { url = URL.createObjectURL(imageBlob(file)); img.src = url; }
        }).catch(() => { if (alive) message.textContent = t('Image unavailable'); });
        grip.onpointerdown = (event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          const rect = dom.getBoundingClientRect();
          if (!rect.width || !rect.height) return;
          resize = { pointer: event.pointerId, x: event.clientX, y: event.clientY, width: rect.width, height: rect.height, percent: current.attrs.width, next: current.attrs.width };
          grip.setPointerCapture(event.pointerId);
        };
        grip.onpointermove = (event) => {
          if (!resize || resize.pointer !== event.pointerId) return;
          const { x, y, width, height, percent } = resize;
          // A centered image grows equally on either side, so the handle travels half the width change.
          const side = width / 2;
          const factor = 1 + ((event.clientX - x) * side + (event.clientY - y) * height) / (side ** 2 + height ** 2);
          resize.next = boundedPercent(percent * factor);
          dom.style.width = `${resize.next}%`;
        };
        grip.onpointerup = (event) => {
          if (!resize || resize.pointer !== event.pointerId) return;
          grip.onpointermove?.(event);
          const width = resize.next;
          resize = null;
          commit(width);
        };
        grip.onpointercancel = grip.onlostpointercapture = () => { if (resize) { resize = null; sync(); } };
        grip.onkeydown = (event) => {
          if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
          event.preventDefault(); commit(boundedPercent(current.attrs.width + (event.key === 'ArrowRight' ? 2 : -2)));
        };
        sync();
        return {
          dom,
          update(next) { if (next.type !== current.type || next.attrs.asset !== current.attrs.asset) return false; current = next; if (!resize) sync(); return true; },
          selectNode: () => dom.classList.add('is-selected'),
          deselectNode: () => dom.classList.remove('is-selected'),
          stopEvent: (event) => event.target === grip,
          ignoreMutation: () => true,
          destroy() { alive = false; if (url) URL.revokeObjectURL(url); },
        };
      };
    },
  });
}

const boundedPercent = (value: number) => Math.max(18, Math.min(100, Math.round(value)));

export function ReportWriting({ caseId, content, layout, files, autoFocus, pending, onChange, onFiles, notice, reportStyle }: {
  caseId: string; content: JSONContent; layout: DocumentLayout; files: BoardFile[]; autoFocus: boolean; pending: RefObject<Promise<void> | null>;
  onChange: (content: JSONContent) => void; onFiles: () => Promise<void>; notice: (message: string, error?: boolean) => void; reportStyle?:string;
}) {
  const language=useLanguage();
  const host = useRef<HTMLDivElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  const revealNewSheet = useRef(false);
  const menu = useRef<HTMLDivElement>(null);
  const callbacks = useRef({ onChange, onFiles, notice });
  const last = useRef(content);
  const shouldFocus = useRef(autoFocus);
  const [editor, setEditor] = useState<Editor>();
  const [styles, setStyles] = useState(false);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<{ text: string; url: string; error?: string }>();
  const [, refresh] = useState(0);
  callbacks.current = { onChange, onFiles, notice };

  function addFiles(task: () => Promise<BoardFile[]>, target: Editor, position?: number) {
    if (pending.current) return;
    setBusy(true);
    pending.current = (async () => {
      const selected = await task();
      if (!selected.length || target.isDestroyed) return;
      insertPhotos(target, selected, position);
      await callbacks.current.onFiles();
    })().catch((error) => callbacks.current.notice(errorText(error), true)).finally(() => { setBusy(false); pending.current = null; });
  }

  useEffect(() => {
    if (!host.current) return;
    const value = new Editor({
      element: host.current, content: last.current, autofocus: shouldFocus.current ? 'start' : false, injectCSS: false,
      extensions: [StarterKit.configure({ trailingNode: false, heading: { levels: [1, 2, 3, 4, 5, 6] }, link: { openOnClick: false, linkOnPaste: false,
        isAllowedUri: (href) => Boolean(parseBoardLink(href)) } }), NormalAfterHeading, PageBreak, reportImage(caseId), ...writingTables],
      editorProps: {
        attributes: { class: `report-writing${reportStyle === 'systematisation' ? ' systematisation-report' : ''}`, role: 'textbox', 'aria-label': 'Report text', 'aria-multiline': 'true', spellcheck: 'true' },
        handlePaste: (_view, event) => {
          const list = Array.from(event.clipboardData?.files ?? []).filter(file => file.type.startsWith('image/'));
          if (!list.length) return false;
          addFiles(async () => api.attachReportImages(caseId, await uploads(list)), value);
          return true;
        },
        handleDrop: (view, event, _slice, moved) => {
          if (moved) return false;
          const list = Array.from(event.dataTransfer?.files ?? []).filter(file => file.type.startsWith('image/'));
          if (!list.length) return false;
          const position = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
          addFiles(async () => api.attachReportImages(caseId, await uploads(list)), value, position);
          return true;
        },
      },
      onUpdate: ({ editor: active }) => { last.current = active.getJSON(); callbacks.current.onChange(last.current); },
      onTransaction: () => refresh((revision) => revision + 1),
    });
    setEditor(value);
    return () => value.destroy();
  }, [caseId]);

  useEffect(() => {
    if (!editor || content === last.current) return;
    last.current = content;
    editor.commands.setContent(content, { emitUpdate: false });
  }, [editor, content]);

  useEffect(() => {
    const background = paper.current;
    if (!editor || !background) return;
    const view = editor.view.dom;
    let frame = 0;
    function schedule() {
      if (!frame) frame = requestAnimationFrame(draw);
    }
    function changed({ transaction }: { transaction: { docChanged: boolean } }) {
      if (transaction.docChanged) schedule();
    }
    function draw() {
      frame = 0;
      if (!background) return;
      layoutWritingSheets(view, background);
      if (revealNewSheet.current) {
        revealNewSheet.current = false;
        const stage = background.closest<HTMLElement>('.writing-stage');
        const sheet = background.lastElementChild as HTMLElement | null;
        if (stage && sheet) stage.scrollTop = sheet.offsetTop;
      }
    }
    const observer = new ResizeObserver(schedule);
    observer.observe(view);
    editor.on('transaction', changed);
    schedule();
    return () => {
      observer.disconnect();
      editor.off('transaction', changed);
      cancelAnimationFrame(frame);
    };
  }, [editor, layout.margin, layout.font]);

  useEffect(() => {
    if (!styles) return;
    function outside(event: PointerEvent) { if (event.target instanceof window.Node && !menu.current?.contains(event.target)) setStyles(false); }
    function closeOnEscape(event: KeyboardEvent) { if (event.key === 'Escape') { setStyles(false); editor?.commands.focus(); } }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', closeOnEscape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', closeOnEscape); };
  }, [editor, styles]);

  useEffect(()=>{ if(editor)editor.view.dom.setAttribute('aria-label',t('Report text')); },[editor,language]);
  const level = editor?.getAttributes('heading').level ?? 0;
  const keepSelection = (event: React.MouseEvent) => event.preventDefault();
  const caseImages = files.filter((file) => file.mime.startsWith('image/'));
  const imageSelected = editor?.state.selection instanceof NodeSelection && editor.state.selection.node.type.name === 'reportImage';
  const useStyle = (value: number) => {
    if (value) editor?.chain().focus().setHeading({ level: value as 1 | 2 | 3 | 4 | 5 | 6 }).run();
    else editor?.chain().focus().setParagraph().run();
    setStyles(false);
  };

  function insertLink() {
    if (!link || !editor) return;
    const url = parseBoardLink(link.url);
    if (!url) { setLink({ ...link, error: 'Use an HTTP or HTTPS address.' }); return; }
    if (editor.state.selection.empty && !editor.isActive('link')) {
      editor.chain().focus().insertContent({ type: 'text', text: link.text.trim() || url.href, marks: [{ type: 'link', attrs: { href: url.href } }] }).run();
    } else editor.chain().focus().extendMarkRange('link').setLink({ href: url.href }).run();
    setLink(undefined);
  }

  function addSheet() {
    if (!editor) return;
    const { state, view } = editor;
    const { pageBreak, paragraph } = state.schema.nodes;
    const end = state.doc.content.size;
    const transaction = state.tr.insert(end, Fragment.fromArray([pageBreak.create(), paragraph.create()]));
    transaction.setSelection(TextSelection.create(transaction.doc, end + 2));
    revealNewSheet.current = true;
    view.dispatch(closeHistory(transaction));
    view.focus();
  }

  function focusSheet(event: React.MouseEvent<HTMLDivElement>) {
    if (!editor || !paper.current || !window.getSelection()?.isCollapsed) return;
    const { state, view } = editor;
    if (event.target !== event.currentTarget && event.target !== host.current && event.target !== view.dom) return;
    const sheet = Array.from(paper.current.children).findIndex((element) => {
      const { top, bottom } = element.getBoundingClientRect();
      return event.clientY >= top && event.clientY < bottom;
    });
    if (sheet < 0) return;
    const boundaries: number[] = [];
    state.doc.forEach((node, pos) => { if (node.type.name === 'pageBreak') boundaries.push(pos); });
    const start = sheet ? boundaries[sheet - 1] + 1 : 0;
    const end = boundaries[sheet] ?? state.doc.content.size;
    const selection = TextSelection.findFrom(state.doc.resolve(end), -1, true);
    if (!selection || selection.from < start) return;
    view.dispatch(state.tr.setSelection(selection));
    view.focus();
  }

  const pageStyle = { '--writing-inset': `${{ narrow: 13, standard: 18, wide: 26 }[layout.margin]}mm`,
    '--report-body': layout.font === 'serif' ? 'Georgia,"Times New Roman",serif' : '"Segoe UI",Arial,sans-serif' } as CSSProperties;
  return <section className="writing-editor" aria-label={t("Writing editor")}>
    <div className="paper-toolbar writing-toolbar" role="toolbar" aria-label={t("Writing tools")}>
      <div className="paper-actions">
        <div className="writing-style" ref={menu}>
          <button type="button" className="secondary small writing-style-trigger" aria-label={t("Стили текста")} aria-haspopup="menu" aria-expanded={styles} onMouseDown={keepSelection} onClick={() => setStyles(!styles)}>
            {t(writingStyles[level] ?? writingStyles[0])} <ChevronDown size={13} />
          </button>
          {styles && <div className="writing-style-menu" role="menu" aria-label={t("Стили текста")}>
            {[1, 2, 3, 4, 5, 6, 0].map((value) => <button type="button" key={value} role="menuitemradio" aria-checked={value === level}
              data-level={value} onMouseDown={keepSelection} onClick={() => useStyle(value)}>{t(writingStyles[value])}</button>)}
          </div>}
        </div>
        {([[Bold, 'bold', 'Bold', () => editor?.chain().focus().toggleBold().run()], [Italic, 'italic', 'Italic', () => editor?.chain().focus().toggleItalic().run()],
          [Underline, 'underline', 'Underline', () => editor?.chain().focus().toggleUnderline().run()], [List, 'bulletList', 'Bulleted list', () => editor?.chain().focus().toggleBulletList().run()],
          [ListOrdered, 'orderedList', 'Numbered list', () => editor?.chain().focus().toggleOrderedList().run()], [Quote, 'blockquote', 'Quote', () => editor?.chain().focus().toggleBlockquote().run()]] as const)
          .map(([Icon, name, label, action]) => <button key={name} type="button" className="icon-button" title={t(label)} aria-label={t(label)} aria-pressed={editor?.isActive(name) ?? false} onMouseDown={keepSelection} onClick={action}><Icon size={15}/></button>)}
        <button type="button" className="icon-button" title={t("Link")} aria-label={t("Link")} onMouseDown={keepSelection} onClick={() => setLink({ text: '', url: editor?.getAttributes('link').href ?? '' })}><Link2 size={16}/></button>
        <button type="button" className="secondary small" disabled={busy || !editor} onMouseDown={keepSelection} onClick={() => { if (editor) addFiles(() => api.chooseReportImages(caseId), editor); }}><ImagePlus size={15}/> {t(" Photo")}</button>
        {editor?.isActive('table') && <><button type="button" className="secondary small" onMouseDown={keepSelection} onClick={() => editor.commands.command(({ state, dispatch }) => addRowAfter(state, dispatch))}>{t("Добавить строку")}</button><button type="button" className="secondary small" onMouseDown={keepSelection} onClick={() => editor.commands.command(({ state, dispatch }) => deleteRow(state, dispatch))}>{t("Удалить строку")}</button></>}
        {caseImages.length > 0 && <select aria-label={t("Insert case image")} value="" onChange={(event) => {
          const file = caseImages.find(item => item.id === event.target.value); if (file && editor) insertPhotos(editor, [file]);
        }}><option value="" disabled>{t("Case image…")}</option>{caseImages.map(file => <option key={file.id} value={file.id}>{file.name}</option>)}</select>}
        <button type="button" className="icon-button" title={t("Разрыв страницы в позиции курсора")} aria-label={t("Page break")} onMouseDown={keepSelection} onClick={() => editor?.chain().focus().insertContent([{ type: 'pageBreak' }, { type: 'paragraph' }]).run()}><BetweenHorizontalStart size={16}/></button>
      </div>
      <div className="paper-actions">
        <button type="button" className="secondary small" disabled={!editor} onMouseDown={keepSelection} onClick={addSheet}><FilePlus2 size={16}/> {t(" Новый лист")}</button>
        <button type="button" className="icon-button" title={t("Undo")} aria-label={t("Undo")} disabled={!editor?.can().undo()} onMouseDown={keepSelection} onClick={() => editor?.chain().focus().undo().run()}><Undo2 size={16}/></button>
        <button type="button" className="icon-button" title={t("Redo")} aria-label={t("Redo")} disabled={!editor?.can().redo()} onMouseDown={keepSelection} onClick={() => editor?.chain().focus().redo().run()}><Redo2 size={16}/></button>
      </div>
    </div>
    <div className="writing-stage" style={pageStyle}>
      <div className="writing-page" onClick={focusSheet}>
        <div className="writing-paper-layer" ref={paper} aria-hidden="true" />
        <div className="writing-content" ref={host} />
      </div>
    </div>
    <div className="writing-status">{busy ? t("Adding images…") : imageSelected ? t("Drag the corner to resize the image.") : t("A4 export · Enter after a heading starts body text")}</div>
    {link && <Dialog title={t("Insert link")} onClose={() => setLink(undefined)}><div className="dialog-form form-stack" onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); insertLink(); } }}>
      <label>{t("Web address")}<input value={link.url} autoFocus onChange={(event) => setLink({ ...link, url: event.target.value, error: undefined })} /></label>
      {editor?.state.selection.empty && !editor?.isActive('link') && <label>{t("Displayed text")}<input value={link.text} onChange={(event) => setLink({ ...link, text: event.target.value })}/></label>}
      <ErrorMessage message={link.error ?? ''} />
      <div className="dialog-actions"><button type="button" className="secondary" onClick={() => setLink(undefined)}>{t("Cancel")}</button><button type="button" className="primary" onClick={insertLink}>{t("Insert link")}</button></div>
    </div></Dialog>}
  </section>;
}

const sheetGap = 24;

function layoutWritingSheets(view: HTMLElement, background: HTMLElement) {
  const editor = view.getBoundingClientRect();
  const paperHeight = background.getBoundingClientRect().width * 297 / 210;
  const padding = getComputedStyle(view.parentElement!);
  const verticalInset = parseFloat(padding.paddingTop) + parseFloat(padding.paddingBottom);
  const breaks = Array.from(view.querySelectorAll<HTMLElement>(':scope > [data-report-page-break]'));
  const bounds = breaks.map((element) => element.getBoundingClientRect());
  let contentTop = 0;
  let pageTop = 0;

  // Exclude the existing spacers when measuring how much content is on each sheet.
  for (const [index, boundary] of [...bounds, null].entries()) {
    const contentEnd = boundary ? boundary.top - editor.top : editor.height;
    const contentHeight = contentEnd - contentTop;
    const height = Math.max(paperHeight, contentHeight + verticalInset);
    let sheet = background.children[index] as HTMLElement | undefined;
    if (!sheet) {
      sheet = document.createElement('div');
      sheet.className = 'writing-paper';
      background.append(sheet);
    }
    sheet.style.top = `${pageTop}px`;
    sheet.style.height = `${height}px`;
    pageTop += height + sheetGap;
    if (boundary) {
      breaks[index].style.height = `${height - contentHeight + sheetGap}px`;
      contentTop = boundary.bottom - editor.top;
    }
  }
  while (background.children.length > breaks.length + 1) background.lastElementChild?.remove();
  background.style.height = `${pageTop - sheetGap}px`;
}

function insertPhotos(editor: Editor, selected: BoardFile[], position?: number) {
  const content = selected.map((file) => ({ type: 'reportImage', attrs: { asset: file.id, width: 74, alt: file.name } }));
  const chain = editor.chain().focus();
  if (position === undefined) chain.insertContent([...content, { type: 'paragraph' }]).run();
  else chain.insertContentAt(position, [...content, { type: 'paragraph' }]).run();
}
