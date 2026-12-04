// Localized interface
import { t, useLanguage } from "../i18n";
import { useEffect, useRef, useState, type ClipboardEvent, type CSSProperties, type DragEvent, type PointerEvent, type RefObject } from 'react';
import { ArrowDown, ArrowUp, FileInput, Image, Link2, Maximize2, Minus, MousePointer2, Plus, Redo2, Sparkles, Trash2, Type, Undo2 } from 'lucide-react';
import { api, errorText } from '../api';
import { imageBlob, parseBoardLink, uploads } from '../graph/media';
import type { BoardFile } from '../graph/model';
import { Dialog, ErrorMessage } from '../ui';
import { GeminiDialog } from './GeminiDialog';
import { ReportInspector } from './ReportInspector';
import { blankPage, clamp, fitObject, paper, resizeObject, textObject, type Bounds, type ImageFit, type PaperPage, type ReportObject, type ReportSheet } from './reportModel';
import './report-paper.css';

type Point = Pick<Bounds, 'x' | 'y'>;
type Gesture = { pointer: number; startX: number; startY: number; scaleX: number; scaleY: number; original: ReportObject; resize: boolean };
type Correction = { pageId: string; objectId: string; original: string; start: number; end: number };
type IncomingPdf = { name: string; data: Uint8Array };
const isTextInput = (target: unknown) => target instanceof Element && Boolean(target.closest('input, textarea, select, dialog'));

function PaperImage({ caseId, asset, fit, alt }: { caseId: string; asset: string; fit: ImageFit; alt: string }) {
  useLanguage();
  const [state, setState] = useState<{ url?: string; error?: boolean }>({});
  useEffect(() => {
    let active = true;
    let url: string | undefined;
    setState({});
    void api.getBoardFile(caseId, asset).then((file) => {
      if (active) { url = URL.createObjectURL(imageBlob(file)); setState({ url }); }
    }).catch(() => { if (active) setState({ error: true }); });
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [asset, caseId]);
  return state.url && !state.error ? <img src={state.url} alt={alt} draggable={false} style={{ objectFit: fit }}
    onError={() => setState({ error: true })} /> : <span className="paper-image-message">{state.error ? t("Image unavailable") : t("Loading image…")}</span>;
}

export function ReportPaper({ caseId, sheet, files, pending, onChange, onFiles, notice }: {
  caseId: string; sheet: ReportSheet; files: BoardFile[]; pending: RefObject<Promise<void> | null>;
  onChange: (sheet: ReportSheet) => void; onFiles: () => Promise<void>; notice: (message: string, error?: boolean) => void;
}) {
  useLanguage();
  const [pageId, setPageId] = useState(sheet.pages[0].id);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [tool, setTool] = useState<'select' | 'text'>('select');
  const [guides, setGuides] = useState(true);
  const [fit, setFit] = useState(.72);
  const [zoom, setZoom] = useState<number | null>(null);
  const [dragged, setDragged] = useState<ReportObject | null>(null);
  const [link, setLink] = useState(false);
  const [correction, setCorrection] = useState<Correction | null>(null);
  const [status, setStatus] = useState('');
  const latest = useRef(sheet);
  const stage = useRef<HTMLDivElement>(null);
  const article = useRef<HTMLElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const origin = useRef<Point | null>(null);
  const history = useRef<{ undo: ReportSheet[]; redo: ReportSheet[] }>({ undo: [], redo: [] });
  const firstEdit = useRef(false);
  const page = sheet.pages.find((item) => item.id === pageId) ?? sheet.pages[0];
  const pageIndex = sheet.pages.findIndex((item) => item.id === page.id);
  const object = page.objects.find((item) => item.id === selected);
  const scale = zoom ?? fit;
  const caseImages = files.filter((file) => file.mime.startsWith('image/'));

  useEffect(() => { latest.current = sheet; }, [sheet]);
  useEffect(() => {
    const area = stage.current;
    if (!area) return;
    const observer = new ResizeObserver(() => setFit(Math.min(1, Math.max(.3, (area.clientWidth - 38) / paper.width))));
    observer.observe(area);
    return () => observer.disconnect();
  }, []);

  function store(next: ReportSheet, remember = true) {
    if (remember) {
      history.current.undo = [...history.current.undo.slice(-39), latest.current];
      history.current.redo = [];
    }
    latest.current = next;
    onChange(next);
  }

  function editPage(id: string, change: (page: PaperPage) => PaperPage, remember = true) {
    if (!latest.current.pages.some((item) => item.id === id)) return;
    store({ pages: latest.current.pages.map((item) => item.id === id ? change(item) : item) }, remember);
  }

  function replaceObject(updated: ReportObject, remember = true) {
    editPage(page.id, (current) => ({ ...current, objects: current.objects.map((item) => item.id === updated.id ? fitObject(updated) : item) }), remember);
  }

  function switchPage(id: string) { setPageId(id); setSelected(null); setEditing(null); origin.current = null; }

  function travel(direction: 'undo' | 'redo') {
    const next = history.current[direction].pop();
    if (!next) return;
    history.current[direction === 'undo' ? 'redo' : 'undo'].push(latest.current);
    setEditing(null); setSelected(null);
    store(next, false);
  }

  function addObjects(id: string, items: ReportObject[]) {
    const target = latest.current.pages.find((entry) => entry.id === id);
    if (!target || !items.length) return false;
    if (target.objects.length + items.length > paper.maxObjects) { notice('This page has reached its object limit.', true); return false; }
    editPage(id, (current) => ({ ...current, objects: [...current.objects, ...items.map(fitObject)] }));
    setPageId(id); setSelected(items.at(-1)!.id); setTool('select');
    return true;
  }

  function point(clientX: number, clientY: number) {
    const box = article.current?.getBoundingClientRect();
    if (!box) return { x: page.margin, y: page.margin };
    return { x: clamp((clientX - box.left) * paper.width / box.width, 0, paper.width - 18),
      y: clamp((clientY - box.top) * paper.height / box.height, 0, paper.height - 18) };
  }

  function nextPosition() {
    if (origin.current) return origin.current;
    const inset = page.margin + Math.min(160, page.objects.length * 12);
    return { x: inset, y: inset };
  }

  function beginEditing(id: string) { firstEdit.current = true; setSelected(id); setEditing(id); }

  function placeText(position: Point, text = '', url?: string, edit = false) {
    const item = textObject(position.x, position.y, text.slice(0, paper.maxText), url);
    item.width = Math.min(item.width, paper.width - item.x);
    item.height = Math.min(item.height, paper.height - item.y);
    if (addObjects(page.id, [item]) && edit) beginEditing(item.id);
  }

  function handleSheet(event: PointerEvent<HTMLElement>) {
    if (event.button !== 0 || !(event.target instanceof Element) || event.target.closest('.paper-object')) return;
    const at = point(event.clientX, event.clientY);
    origin.current = at;
    setSelected(null); setEditing(null);
    if (tool === 'text') { event.preventDefault(); placeText(at, '', undefined, true); }
    else stage.current?.focus({ preventScroll: true });
  }

  function startGesture(event: PointerEvent<HTMLElement>, item: ReportObject, resize = false) {
    if (event.button !== 0 || isTextInput(event.target)) return;
    event.stopPropagation();
    if (editing !== item.id) {
      setEditing(null);
      stage.current?.focus({ preventScroll: true });
    }
    setSelected(item.id);
    const sheetBounds = article.current?.getBoundingClientRect();
    gesture.current = { pointer: event.pointerId, startX: event.clientX, startY: event.clientY,
      scaleX: sheetBounds?.width ? sheetBounds.width / paper.width : scale, scaleY: sheetBounds?.height ? sheetBounds.height / paper.height : scale,
      original: item, resize };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function gestureObject(event: PointerEvent<HTMLElement>) {
    const start = gesture.current;
    if (!start || event.pointerId !== start.pointer) return null;
    const dx = (event.clientX - start.startX) / start.scaleX;
    const dy = (event.clientY - start.startY) / start.scaleY;
    const item = start.original;
    if (Math.abs(dx) + Math.abs(dy) < 2) return item;
    if (!start.resize) return fitObject({ ...item, x: item.x + dx, y: item.y + dy });
    return resizeObject(item, dx, dy, event.shiftKey);
  }

  function finishGesture(event: PointerEvent<HTMLElement>) {
    const edit = gestureObject(event);
    if (!edit) return;
    const before = gesture.current?.original;
    gesture.current = null; setDragged(null);
    if (edit !== before) replaceObject(edit);
  }

  function removeObject() {
    editPage(page.id, (current) => ({ ...current, objects: current.objects.filter((item) => item.id !== selected) }));
    setSelected(null); setEditing(null);
  }

  function reorderPage(shift: number) {
    const pages = [...latest.current.pages];
    const destination = pageIndex + shift;
    if (destination < 0 || destination >= pages.length) return;
    [pages[pageIndex], pages[destination]] = [pages[destination], pages[pageIndex]];
    store({ pages });
  }

  function work(action: () => Promise<void>) {
    if (pending.current) return;
    setStatus('Working…');
    pending.current = action().catch((error) => notice(errorText(error), true))
      .finally(() => { pending.current = null; setStatus(''); });
  }

  function addImages(installed: BoardFile[], at: Point, id: string) {
    addObjects(id, installed.map((file, index) => ({
      id: crypto.randomUUID(), kind: 'image', asset: file.id, fit: 'contain',
      x: at.x + index * 16, y: at.y + index * 16, width: 340, height: 240,
    })));
  }

  function chooseImages(background = false) {
    const id = page.id;
    const at = nextPosition();
    work(async () => {
      const images = await api.chooseReportImages(caseId);
      if (!images.length) return;
      if (background) editPage(id, (current) => ({ ...current, image: images[0].id }));
      else addImages(images, at, id);
      await onFiles();
    });
  }

  function importPdf(getFile: () => Promise<IncomingPdf | null>) {
    work(async () => {
      const file = await getFile();
      if (!file) return;
      setStatus('Opening PDF…');
      const { renderPdfPages } = await import('./importReportPdf');
      const usable = () => latest.current.pages.filter((item) => latest.current.pages.length > 1 || item.objects.length || item.image || item.background !== '#ffffff');
      const pages = await renderPdfPages(file, paper.maxPages - usable().length, setStatus);
      const previous = usable();
      if (previous.length + pages.length > paper.maxPages) throw new Error('This report no longer has room for these pages.');
      const images = await api.storeReportPdfPages(caseId, pages);
      const inserted = images.map((image): PaperPage => ({ ...blankPage(), image: image.id, margin: 0, backgroundFit: 'contain' }));
      const current = usable();
      if (current.length + inserted.length > paper.maxPages) throw new Error('This report no longer has room for these pages.');
      store({ pages: [...current, ...inserted] });
      switchPage(inserted[0].id);
      await onFiles();
      notice(`Imported ${inserted.length} PDF ${inserted.length === 1 ? 'page' : 'pages'}.`);
    });
  }

  function incomingFiles(files: File[], at: Point) {
    if (files.length === 1 && (files[0].type === 'application/pdf' || /\.pdf$/i.test(files[0].name))) {
      importPdf(async () => {
        if (!files[0].size || files[0].size > 25 * 1024 * 1024) throw new Error('Choose a PDF file of up to 25 MB.');
        return { name: files[0].name, data: new Uint8Array(await files[0].arrayBuffer()) };
      });
      return;
    }
    const id = page.id;
    work(async () => {
      const added = await api.attachReportImages(caseId, await uploads(files));
      addImages(added, at, id);
      await onFiles();
    });
  }

  function paste(event: ClipboardEvent<HTMLDivElement>) {
    if (event.target instanceof Element && event.target.closest('dialog')) return;
    const incoming = Array.from(event.clipboardData.files);
    if (incoming.length) { event.preventDefault(); incomingFiles(incoming, nextPosition()); return; }
    if (isTextInput(event.target)) return;
    const text = event.clipboardData.getData('text/plain');
    const url = parseBoardLink(text);
    if (text.trim()) { event.preventDefault(); placeText(nextPosition(), text, url?.href); }
  }

  function drop(event: DragEvent<HTMLElement>) {
    if (!event.dataTransfer.files.length) return;
    event.preventDefault();
    incomingFiles(Array.from(event.dataTransfer.files), point(event.clientX, event.clientY));
  }

  function proofread() {
    if (!object || object.kind === 'image' || !object.text.trim()) return;
    const input = editor.current;
    const from = input?.selectionStart ?? 0;
    const to = input?.selectionEnd ?? 0;
    const start = from !== to ? from : 0;
    const end = from !== to ? to : object.text.length;
    const sample = object.text.slice(start, end);
    if (!sample.trim() || sample.length > paper.maxCorrection) { notice('Select up to 4,000 characters to correct.', true); return; }
    setCorrection({ pageId: page.id, objectId: object.id, original: object.text, start, end });
  }

  function applyCorrection(suggestion: string) {
    if (!correction) return;
    const current = latest.current.pages.find((item) => item.id === correction.pageId)?.objects.find((item) => item.id === correction.objectId);
    if (!current || current.kind === 'image' || current.text !== correction.original) { notice('The text changed while this correction was open.', true); return; }
    const text = current.text.slice(0, correction.start) + suggestion + current.text.slice(correction.end);
    if (text.length > paper.maxText) { notice('The correction would make this text box too long.', true); return; }
    editPage(correction.pageId, (target) => ({ ...target, objects: target.objects.map((item) => item.id === current.id ? { ...current, text } : item) }));
    setCorrection(null);
  }

  return <section className="report-paper" aria-label={t("Report page editor")}>
    <div className="paper-toolbar" role="toolbar" aria-label={t("Report tools")}>
      <div className="paper-actions">
        <button type="button" className="icon-button" title={t("Select (V)")} aria-label={t("Select objects")} aria-pressed={tool === 'select'} onClick={() => setTool('select')}><MousePointer2 size={17} /></button>
        <button type="button" className="secondary small" aria-pressed={tool === 'text'} title={t("Place text (T)")} onClick={() => { setTool('text'); setEditing(null); }}><Type size={16} /> {t(" Text")}</button>
        <button type="button" className="secondary small" disabled={Boolean(status)} onClick={() => chooseImages()}><Image size={16} /> {t(" Photo")}</button>
        <button type="button" className="secondary small" onClick={() => setLink(true)}><Link2 size={15} /> {t(" Link")}</button>
        {caseImages.length > 0 && <select className="paper-image-select" aria-label={t("Insert case image")} value="" onChange={(event) => {
          const item = caseImages.find((file) => file.id === event.target.value);
          if (item) addImages([item], nextPosition(), page.id);
        }}><option value="" disabled>{t("Case image…")}</option>{caseImages.map((file) => <option key={file.id} value={file.id}>{file.name}</option>)}</select>}
        <button type="button" className="secondary small" disabled={Boolean(status)} onClick={() => importPdf(() => api.chooseReportPdf(caseId))}><FileInput size={16} /> {t(" Import PDF")}</button>
      </div>
      <div className="paper-actions">
        <button type="button" className="icon-button" title={t("Undo (Ctrl+Z)")} aria-label={t("Undo report change")} disabled={!history.current.undo.length} onClick={() => travel('undo')}><Undo2 size={16} /></button>
        <button type="button" className="icon-button" title={t("Redo (Ctrl+Y)")} aria-label={t("Redo report change")} disabled={!history.current.redo.length} onClick={() => travel('redo')}><Redo2 size={16} /></button>
        <button type="button" className="secondary small paper-ai" title={t("Proofread the selected text")} disabled={!object || object.kind === 'image' || !object.text.trim()}
          onPointerDown={(event) => event.preventDefault()} onClick={proofread}><Sparkles size={15} /> {t(" Gemini")}</button>
      </div>
    </div>
    <div className="paper-workspace">
      <aside className="paper-pages" aria-label={t("Report pages")}>
        <header><h3>{t("Pages")}</h3><button type="button" className="icon-button" title={t("Add page")} aria-label={t("Add page")} disabled={sheet.pages.length >= paper.maxPages || Boolean(status)}
          onClick={() => { const next = blankPage(); store({ pages: [...latest.current.pages, next] }); switchPage(next.id); }}><Plus size={16} /></button></header>
        <div className="paper-page-list">
          {sheet.pages.map((item, index) => <button key={item.id} type="button" className="paper-page-link" aria-current={page.id === item.id ? 'page' : undefined}
            aria-label={t("Page {0}", index + 1)} onClick={() => switchPage(item.id)}>
            <span className="paper-mini" style={{ background: item.background }}><i /><i /></span>
            <span>{index + 1}</span>
          </button>)}
        </div>
        <div className="paper-actions paper-pages-edit">
          <button type="button" className="icon-button" title={t("Move page up")} aria-label={t("Move page up")} disabled={pageIndex === 0 || Boolean(status)} onClick={() => reorderPage(-1)}><ArrowUp size={14} /></button>
          <button type="button" className="icon-button" title={t("Move page down")} aria-label={t("Move page down")} disabled={pageIndex === sheet.pages.length - 1 || Boolean(status)} onClick={() => reorderPage(1)}><ArrowDown size={14} /></button>
          <button type="button" className="icon-button danger-icon" title={t("Delete page")} aria-label={t("Delete page")} disabled={sheet.pages.length === 1 || Boolean(status)} onClick={() => {
            const pages = latest.current.pages.filter((item) => item.id !== page.id);
            store({ pages }); switchPage(pages[Math.min(pageIndex, pages.length - 1)].id);
          }}><Trash2 size={14} /></button>
        </div>
      </aside>
      <div className="paper-center">
        <div className={`paper-stage paper-tool-${tool}`} ref={stage} tabIndex={0} aria-label={t("Report canvas")} onPaste={paste} onKeyDown={(event) => {
          if (isTextInput(event.target)) return;
          const key = event.key.toLowerCase();
          if ((event.ctrlKey || event.metaKey) && (key === 'z' || key === 'y')) { event.preventDefault(); travel(key === 'y' || event.shiftKey ? 'redo' : 'undo'); }
          else if (key === 'delete' && object) { event.preventDefault(); removeObject(); }
          else if ((!event.ctrlKey && !event.metaKey && !event.altKey && (key === 't' || key === 'v')) || key === 'escape') {
            event.preventDefault(); setTool(key === 't' ? 'text' : 'select'); if (key === 'escape') setSelected(null);
          }
          else if (event.key === 'Enter' && object && object.kind !== 'image') { event.preventDefault(); beginEditing(object.id); }
        }}>
          <div className="paper-scaled" style={{ width: paper.width * scale, height: paper.height * scale }}>
            <article tabIndex={-1} className="paper-sheet" aria-label={t("A4 page {0}", pageIndex + 1)} ref={article}
              style={{ width: paper.width, height: paper.height, transform: `scale(${scale})`, background: page.background }}
              onPointerDown={handleSheet} onPointerMove={(event) => { if (gesture.current) setDragged(gestureObject(event)); }} onPointerUp={finishGesture}
              onPointerCancel={() => { gesture.current = null; setDragged(null); }}
              onLostPointerCapture={() => { gesture.current = null; setDragged(null); }}
              onDragOver={(event) => { if (event.dataTransfer.types.includes('Files')) event.preventDefault(); }} onDrop={drop}>
              <div className="paper-artwork">
                {page.image && <div className="paper-background"><PaperImage key={page.image} caseId={caseId} asset={page.image} fit={page.backgroundFit} alt={t("Page background")} /></div>}
                {guides && page.margin > 0 && <div className="paper-guide" style={{ inset: page.margin }} aria-hidden="true" />}
                {page.objects.map((stored) => {
                  const item = dragged?.id === stored.id ? dragged : stored;
                  const active = item.id === selected;
                  const typing = item.id === editing && item.kind !== 'image';
                  const style: CSSProperties = item.kind === 'image' ? {} : {
                    color: item.color, fontFamily: paper.fonts[item.font], fontSize: item.size, textAlign: item.align, fontWeight: item.bold ? 700 : 400,
                    fontStyle: item.italic ? 'italic' : 'normal', textDecoration: item.underline ? 'underline' : 'none', lineHeight: item.lineHeight, padding: item.padding,
                  };
                  return <div className={`paper-object${active ? ' is-selected' : ''}${typing ? ' is-editing' : ''}`} data-object={item.kind} key={item.id}
                    style={{ left: item.x, top: item.y, width: item.width, height: item.height }}
                    onPointerDown={(event) => { if (!typing) startGesture(event, item); }}
                    onDoubleClick={() => { if (item.kind !== 'image') beginEditing(item.id); }}>
                    {item.kind === 'image' ? <PaperImage caseId={caseId} asset={item.asset} fit={item.fit} alt={caseImages.find((file) => file.id === item.asset)?.name ?? 'Report photo'} />
                      : typing ? <textarea ref={editor} className="paper-object-text" aria-label={t("Page text")} autoFocus spellCheck={false}
                        style={style} value={item.text} maxLength={paper.maxText} placeholder={t("Type here…")}
                        onChange={(event) => {
                          const height = Math.min(paper.height - item.y, Math.max(item.height, event.currentTarget.scrollHeight));
                          replaceObject({ ...item, height, text: event.target.value }, firstEdit.current);
                          firstEdit.current = false;
                        }} onKeyDown={(event) => {
                          if (event.key === 'Escape' || (event.key === 'Enter' && (event.ctrlKey || event.metaKey))) {
                            event.preventDefault(); setEditing(null); stage.current?.focus({ preventScroll: true });
                          }
                        }} />
                        : <div className="paper-object-text" style={style}>{item.text || (item.kind === 'link' ? item.url : ' ')}</div>}
                    {active && <button type="button" className="paper-resize" aria-label={t("Resize selected object")} title={t("Resize (Shift keeps proportions)")}
                      onPointerDown={(event) => startGesture(event, item, true)} />}
                  </div>;
                })}
              </div>
            </article>
          </div>
        </div>
        <div className="paper-status">
          <span role="status">{status || (tool === 'text' ? 'Click the sheet to type' : `A4 · Page ${pageIndex + 1} of ${sheet.pages.length}`)}</span>
          <div className="paper-actions">
            <button type="button" className="icon-button" aria-label={t("Zoom out report")} onClick={() => setZoom(clamp(scale - .1, .3, 2))}><Minus size={15} /></button>
            <span>{Math.round(scale * 100)}%</span>
            <button type="button" className="icon-button" aria-label={t("Zoom in report")} onClick={() => setZoom(clamp(scale + .1, .3, 2))}><Plus size={15} /></button>
            <button type="button" className="icon-button" title={t("Fit width")} aria-label={t("Fit report width")} onClick={() => setZoom(null)}><Maximize2 size={14} /></button>
          </div>
        </div>
      </div>
      <ReportInspector page={page} object={object} images={caseImages} guides={guides} busy={Boolean(status)}
        onPage={(values) => editPage(page.id, (current) => ({ ...current, ...values }))} onObject={replaceObject}
        onGuides={() => setGuides(!guides)} onPickBackground={() => chooseImages(true)} onRemove={removeObject}
        onDuplicate={() => { if (object) addObjects(page.id, [{ ...object, id: crypto.randomUUID(), x: object.x + 15, y: object.y + 15 }]); }}
        onLayer={(top) => { if (object) editPage(page.id, (current) => {
          const rest = current.objects.filter((item) => item.id !== object.id);
          return { ...current, objects: top ? [...rest, object] : [object, ...rest] };
        }); }}
        onOpenLink={(url) => void api.openReportLink(caseId, url).catch((error) => notice(errorText(error), true))} onError={(message) => notice(message, true)} />
    </div>
    {link && <LinkDialog onClose={() => setLink(false)} onInsert={(url, text) => { placeText(nextPosition(), text, url); setLink(false); }} />}
    {correction && <GeminiDialog sample={correction.original.slice(correction.start, correction.end)} onClose={() => setCorrection(null)} onApply={applyCorrection} />}
  </section>;
}

function LinkDialog({ onClose, onInsert }: { onClose: () => void; onInsert: (url: string, text: string) => void }) {
  useLanguage();
  const [url, setUrl] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  function insert() {
    const parsed = parseBoardLink(url);
    if (!parsed) { setError('Use a valid HTTP or HTTPS address.'); return; }
    onInsert(parsed.href, text.trim() || parsed.hostname);
  }
  return <Dialog title={t("Insert link")} onClose={onClose}><div className="dialog-form form-stack" onKeyDown={(event) => {
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement) { event.preventDefault(); insert(); }
  }}>
    <label>{t("Displayed text")}<input value={text} maxLength={240} onChange={(event) => setText(event.target.value)} /></label>
    <label>{t("Web address")}<input autoFocus value={url} maxLength={2048} placeholder={t("https://…")} onChange={(event) => setUrl(event.target.value)} /></label>
    <ErrorMessage message={error} />
    <div className="dialog-actions"><button type="button" className="secondary" onClick={onClose}>{t("Cancel")}</button><button type="button" className="primary" onClick={insert}>{t("Insert link")}</button></div>
  </div></Dialog>;
}
