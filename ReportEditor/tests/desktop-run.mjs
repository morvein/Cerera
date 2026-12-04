import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createCanvas } from '@napi-rs/canvas';
import { newReport, paragraph, section, textNode } from '../src/model.ts';

const heading = (text, level = 2) => ({ type:'heading', attrs:{level}, content:textNode(text) });
const note = (number, text = `Сноска ${number} — подтверждение и пояснение.`) => ({ type:'footnote', attrs:{id:randomUUID(),text,url:'https://example.org/evidence',source:''} });
const line = 'Редактор переносит блоки после типографических измерений. Mixed Cyrillic and Latin remain searchable. ';
const collapseSpace = text => text.replace(/\s+/g,' ').trim();

async function pdfPage(file, index = 1) {
  const task = getDocument({ data:new Uint8Array(await readFile(file)), useSystemFonts:true });
  const document = await task.promise;
  const page = await document.getPage(index);
  const contents = await page.getTextContent();
  const text = collapseSpace(contents.items.map(item => item.str ?? '').join(' '));
  return { task, document, page, contents, text };
}

export async function run({ app, main, store, profile }) {
  const messages = [];
  main.webContents.on('console-message', details => { if (details.level === 'error' || details.level === 3) messages.push(details.message); });
  main.webContents.on('preload-error', (_event, _file, error) => { messages.push(error.message); });
  const js = script => main.webContents.executeJavaScript(script, true);
  const call = (name, ...args) => js(`window.__polya.${name}(${args.map(arg => JSON.stringify(arg)).join(',')})`);
  const ready = async () => {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await js('Boolean(window.__polya)')) return;
      await delay(80);
    }
    const body = await js('document.body.innerText');
    throw new Error(`Renderer startup failed: ${messages.join('; ')} ${body.slice(-400)}`);
  };
  await ready();

  await js(`document.querySelector('.sidebar-bottom button.secondary').click()`);
  await js(`(() => {const input = document.querySelector('dialog input'); input.value = 'Проверка интерфейса'; input.dispatchEvent(new Event('input',{bubbles:true})); document.querySelector('dialog form').requestSubmit()})()`);
  for (let count = 0; count < 55 && await js('Boolean(document.querySelector("dialog"))'); count++) await delay(30);
  assert.equal((await call('get')).title, 'Проверка интерфейса');
  assert.equal((await call('get')).doc.content[0].content[0].content[0].text,'Проверка интерфейса');
  assert.ok(store.list().some(item => item.title === 'Проверка интерфейса'));
  const clickTest = await js(`(() => { const editor = document.querySelector('.report-prose'); editor.focus(); return document.activeElement === editor })()`);
  assert.equal(clickTest,true);
  await main.webContents.insertText('Проверка ввода');
  await delay(250);
  assert.match(JSON.stringify((await call('get')).doc), /Проверка ввода/);
  console.log('UI: new report, typing and persistence');

  const dragFixture = newReport('Направляющие');
  dragFixture.doc.content = [section([paragraph('Первый блок'), {type:'paragraph',attrs:{left:16},content:[{type:'text',text:'Ссылка',marks:[{type:'link',attrs:{href:'https://example.org/drag'}}]}]}, paragraph('Последний блок')])];
  await call('load', dragFixture);
  const dragResult = await js(`(async () => {
    const editor = document.querySelector('.report-prose');
    const first = editor.querySelector('p');
    const last = editor.querySelector('p:last-child');
    const link = editor.querySelector('a');
    const sheet = document.querySelector('.paper-under');
    const page = sheet.getBoundingClientRect();
    const scale = page.width / parseFloat(sheet.style.width);
    const midpoint = { clientX: (page.left + page.right) / 2, clientY: (page.top + page.bottom) / 2 };
    const tick = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const send = (target, type, dataTransfer, point = midpoint) => target.dispatchEvent(new DragEvent(type,{ dataTransfer, bubbles:true, cancelable:true, ...point }));
    const shown = () => !!document.querySelector('.drag-guides');
    const initial = shown();
    send(editor,'dragover',new DataTransfer());
    await tick();
    const externalShown = shown();
    first.dispatchEvent(new PointerEvent('pointermove',{ bubbles:true }));
    await tick();
    const grip = document.querySelector('.block-drag-handle');
    if (!grip) return { grip: false };
    const gripBounds = grip.getBoundingClientRect();
    const start = {clientX:gripBounds.left + 9, clientY:gripBounds.top + 9};
    const target = last.getBoundingClientRect();
    const near = {clientX:start.clientX + 16 * 96 / 25.4 * scale - 3, clientY:target.top + 3};
    const transfer = new DataTransfer();
    send(grip,'dragstart',transfer,start);
    send(editor,'dragover',transfer,near);
    await tick();
    const vertical = document.querySelector('.guide-vertical');
    const horizontal = document.querySelector('.guide-horizontal');
    const anchorLine = link.closest('p').getBoundingClientRect().left + 16 * 96 / 25.4 * scale;
    const matched = !!vertical && Math.abs(vertical.getBoundingClientRect().left - anchorLine) < 1;
    const insertionLine = !!horizontal && Math.abs(horizontal.getBoundingClientRect().top - target.top) < 1;
    const dashed = !!vertical && getComputedStyle(vertical).borderLeftStyle === 'dashed';
    send(last,'drop',transfer,near);
    await tick();
    const afterDrop = shown();
    editor.editor.commands.setTextSelection(editor.editor.state.doc.content.size - 2);
    const direct = new DataTransfer();
    const anchor = link.getBoundingClientRect();
    send(link,'dragstart',direct,{ clientX:anchor.left + 5, clientY:(anchor.top + anchor.bottom) / 2 });
    send(editor,'dragover',direct);
    await tick();
    const linkGuide = shown();
    const transferredLink = direct.getData('text/html').includes('https://example.org/drag');
    send(link,'dragend',direct);
    await tick();
    return { initial, externalShown, grip:true, matched, insertionLine, dashed, afterDrop, linkGuide, transferredLink, afterCancel:shown() };
  })()`);
  assert.deepEqual(dragResult,{ initial:false, externalShown:false, grip:true, matched:true, insertionLine:true, dashed:true, afterDrop:false, linkGuide:true, transferredLink:true, afterCancel:false });
  const moved = (await call('get')).doc.content[0].content;
  assert.deepEqual(moved.map(node => node.content?.[0]?.text),['Ссылка','Первый блок','Последний блок']);
  assert.equal(moved[1].attrs.left,16,'Drop snaps to the neighbouring paragraph’s left edge');
  await call('refresh');
  const centered = await js(`(async () => {
    const paragraph = document.querySelector('.report-prose p:last-child');
    const range = document.createRange();
    range.selectNodeContents(paragraph);
    const original = range.getBoundingClientRect();
    const page = document.querySelector('.paper-under').getBoundingClientRect();
    const center = (page.left + page.right) / 2;
    paragraph.dispatchEvent(new PointerEvent('pointermove',{bubbles:true}));
    await new Promise(requestAnimationFrame);
    const grip = document.querySelector('.block-drag-handle');
    const x = grip.getBoundingClientRect().left + 9;
    const clientY = paragraph.getBoundingClientRect().top + 3;
    const destination = x + center - (original.left + original.right) / 2 - 3;
    const dataTransfer = new DataTransfer();
    const send = (element,type,clientX) => element.dispatchEvent(new DragEvent(type,{dataTransfer,bubbles:true,cancelable:true,clientX,clientY}));
    send(grip,'dragstart',x);
    send(paragraph,'dragover',destination);
    await new Promise(requestAnimationFrame);
    const line = document.querySelector('.guide-vertical')?.getBoundingClientRect().left;
    send(paragraph,'drop',destination);
    await new Promise(requestAnimationFrame);
    const updated = document.createRange();
    updated.selectNodeContents(document.querySelector('.report-prose p:last-child'));
    const ink = updated.getBoundingClientRect();
    return Math.abs(line - center) < 1 && Math.abs((ink.left + ink.right) / 2 - center) < 1;
  })()`);
  assert.equal(centered,true,'A short floating line snaps its actual text to the center of the page');
  const alignmentPath = join(profile,'aligned-text.pdf');
  assert.equal(await call('pdf',alignmentPath),alignmentPath);
  const alignedPdf = await pdfPage(alignmentPath);
  const linkX = alignedPdf.contents.items.find(item => item.str?.startsWith('Ссылка'))?.transform[4];
  const paragraphX = alignedPdf.contents.items.find(item => item.str?.startsWith('Первый'))?.transform[4];
  assert.ok(Math.abs(linkX - paragraphX) < .75,'The neighbour and the moved paragraph keep the same left edge in PDF');
  await alignedPdf.task.destroy();
  console.log('Drag guides: dashed edge match, horizontal insertion, persisted text alignment, native link drag and cancellation');

  const previewCanvas = createCanvas(1250, 720);
  const drawing = previewCanvas.getContext('2d');
  drawing.fillStyle = '#e2e8ee'; drawing.fillRect(0, 0, 1250, 720);
  drawing.fillStyle = '#485e79'; drawing.fillRect(95, 90, 1060, 540);
  drawing.strokeStyle = '#c7d5e4'; drawing.lineWidth = 5;
  drawing.fillStyle = '#c7d5e4'; drawing.font = '36px sans-serif';
  drawing.fillText('LOCAL EVIDENCE FIXTURE', 143, 162);
  for (let index = 0; index < 15; index++) drawing.strokeRect(149 + index * 61, 210, 39, 337);
  const image = store.addAsset(previewCanvas.toBuffer('image/png')).hash;
  const bg = createCanvas(210, 297), wash = bg.getContext('2d');
  wash.fillStyle = '#f4f1e8'; wash.fillRect(0, 0, 210, 297);
  wash.fillStyle = '#8797a7'; wash.fillRect(0, 0, 210, 3);
  const background = store.addAsset(bg.toBuffer('image/png')).hash;

  const flow = newReport('Проверка пагинации');
  const blocks = [heading('Методология'), ...Array.from({length:29}, (_, index) => paragraph(`Абзац ${index + 1}. ${line.repeat(index % 4 + 1)}`))];
  blocks.splice(5, 0, { type:'paragraph', content:[...textNode('Ссылка на подтверждение.'), note(1)] });
  blocks.splice(15, 0, { type:'imageBlock', attrs:{asset:image, id:randomUUID(), width:75, caption:'Изображение и его подпись', name:'fixture.png'} });
  blocks.splice(18, 0, heading('Границы страниц'), {type:'blockquote',content:[paragraph(line.repeat(2))]});
  blocks.splice(23, 0, { type:'paragraph', content:[...textNode('Пояснение по источнику.'), note(2)] });
  flow.doc.content = [section(blocks)];
  flow.page.background.asset = background;
  flow.page.header = '{title}';
  await call('load', flow);
  await delay(280); await call('refresh');
  const layout = await call('state');
  assert.ok(layout.pages.length >= 3, JSON.stringify(layout.pages.map(page => page.used)));
  const counts = new Map();
  for (const page of layout.pages) for (const part of page.parts) counts.set(part.pos, (counts.get(part.pos) ?? 0) + 1);
  assert.ok([...counts.values()].every(count => count === 1), 'ordinary blocks remain intact');
  assert.deepEqual(layout.pages.flatMap(page => page.notes.map(note => note.number)), [1, 2]);
  for (const page of layout.pages) for (const footnote of page.notes) assert.ok(page.parts.some(part => part.pos < footnote.pos && /Ссылка|Пояснение/.test(part.text)), 'footnote shares reference page');
  assert.equal(await js(`document.querySelectorAll('.paper-background').length`), layout.pages.length);
  const sizes = await js(`(() => {const image=document.querySelector('.report-figure img');return {natural:image.naturalWidth,ratio:image.width/image.height, h:image.height}})()`);
  assert.equal(sizes.natural,1250);
  assert.ok(Math.abs(sizes.ratio - 1250 / 720) < .03);
  const imagePage = layout.pages.findIndex(page => page.parts.some(part => part.kind === 'imageBlock'));
  await call('goTo',imagePage);
  const imageGuide = await js(`(async () => {
    const editor = document.querySelector('.report-prose');
    const figure = editor.querySelector('figure');
    const bounds = figure.getBoundingClientRect();
    const clientX = (bounds.left + bounds.right) / 2;
    const clientY = Math.max(bounds.top + 4, document.querySelector('.viewport').getBoundingClientRect().top + 4);
    const dataTransfer = new DataTransfer();
    const send = (target,type) => target.dispatchEvent(new DragEvent(type,{ dataTransfer, bubbles:true, cancelable:true, clientX, clientY }));
    send(figure,'dragstart'); send(editor,'dragover');
    await new Promise(requestAnimationFrame);
    return !!document.querySelector('.drag-guides');
  })()`);
  assert.equal(imageGuide,true,'Native image drag uses the same transient page guides');
  await writeFile(join(profile,'drag-guides.png'), (await main.webContents.capturePage(undefined,{stayAwake:true})).toPNG());
  await js(`document.querySelector('.report-figure').dispatchEvent(new DragEvent('dragend',{bubbles:true}))`);
  assert.equal(await js(`!!document.querySelector('.drag-guides')`),false);
  const start = layout.pages[0].parts.at(-2).pos;
  const end = layout.pages[2].parts.at(-1).pos;
  await call('deleteFrom', start, end);
  await delay(220);
  assert.ok((await call('state')).pages.length < layout.pages.length, 'content reflows backwards when deleted');
  console.log(`Pagination: ${layout.pages.length} pages, whole paragraphs, figures, background and two notes`);

  const oversized = newReport('Длинный абзац');
  oversized.doc.content = [section([paragraph(line.repeat(98)), paragraph('После длинного абзаца')])];
  await call('load', oversized);
  const oversizedLayout = await call('state');
  assert.ok(oversizedLayout.pages.length >= 3 && oversizedLayout.pages.every(page => !page.issue), 'long paragraph should fragment at measured line boundaries');
  const oversizedPath = join(profile,'long-paragraph.pdf');
  assert.equal(await call('pdf',oversizedPath),oversizedPath);
  const longPdf = await pdfPage(oversizedPath);
  const fragments = [];
  for (let index = 1; index <= longPdf.document.numPages; index++) {
    const page = await longPdf.document.getPage(index);
    const text = collapseSpace((await page.getTextContent()).items.map(item => item.str ?? '').join(' '));
    fragments.push(text.replace(new RegExp(`\\s+${index}\\s*/\\s*${longPdf.document.numPages}$`),''));
  }
  assert.equal((fragments.join(' ').match(/Mixed Cyrillic and Latin remain searchable/g) ?? []).length,98,'All phrases survive the paragraph split');
  await longPdf.task.destroy();

  const continued = newReport('Длинная сноска');
  continued.page.format = 'A5';
  continued.doc.content = [section([{type:'paragraph',content:[...textNode('Референс с длинным пояснением'),note(1, `${line.repeat(65)} Конец сноски.`)]},paragraph('Основной текст после ссылки')])];
  await call('load',continued);
  const continuedLayout = await call('state');
  const continuedNotes = continuedLayout.pages.flatMap(page => page.notes);
  assert.ok(continuedNotes.length > 1 && continuedNotes[0].number === 1 && continuedNotes[1].continued);
  assert.match(continuedNotes.at(-1).text,/Конец сноски\./);

  const tables = newReport('Таблица на двух листах');
  tables.page.format = 'A5';
  const tableRow = (index, isHeading) => ({ type:'tableRow', content:['Маркер','Контекст'].map((text,col) => ({ type:isHeading ? 'tableHeader' : 'tableCell', content:[paragraph(isHeading ? text : `Ячейка ${index + 1}.${col + 1} ${line}`)] })) });
  tables.doc.content = [section([heading('Табличные данные'), {type:'table',content:[tableRow(0,true), ...Array.from({length:24},(_, index) => tableRow(index,false))]}, paragraph('После таблицы')])];
  await call('load',tables);
  await delay(180); await call('refresh');
  const tableLayout = await call('state');
  assert.ok(tableLayout.pages.length > 2 && tableLayout.pages.every(page => !page.issue), 'breakable table pages');
  assert.equal(await js(`document.querySelectorAll('.flow-repeat').length`),tableLayout.pages.length - 1);
  const tablePath = join(profile,'table.pdf');
  assert.equal(await call('pdf',tablePath),tablePath);
  const tablePdf = await pdfPage(tablePath,2);
  assert.match(tablePdf.text,/Маркер Контекст/);
  assert.doesNotMatch(tablePdf.text,/Ячейка 1\s*\.\s*1\b/);
  await tablePdf.task.destroy();
  console.log('Overflow: measured long paragraph, continued footnote, table rows and repeated headers');

  const bundle = newReport('Контрольный аналитический отчёт', 'Проверки');
  bundle.page.header = '{title}';
  bundle.page.footer = 'Внутренний материал';
  bundle.page.background.asset = background;
  bundle.page.background.opacity = .61;
  bundle.doc.content = [section(Array.from({length:20}, (_, index) => {
    const ordinal = index + 1;
    const items = [heading(`Маркер отчёта ${String(ordinal).padStart(2,'0')}`, 2), { type:'paragraph', content:[
      {type:'text',text:'Кириллица / Latin', marks:[{type:'bold'}, {type:'textStyle',attrs:{fontFamily:'Georgia'}}]},
      {type:'text',text:' — курсив',marks:[{type:'italic'}]},
      {type:'text',text:' проверяемая ссылка',marks:[{type:'link',attrs:{href:'https://example.org/report'}}]}, note(ordinal),
    ] }];
    if (index === 1) items.push({ type:'imageBlock', attrs:{asset:image,width:65,caption:'Тестовая иллюстрация', id:randomUUID(),name:'fixture.png'} });
    if (index === 2) items.push({ type:'directoryBlock',attrs:{kind:'toc',depth:2} });
    return index === 19 ? items : [...items,{type:'pageBreak'}];
  }).flat())];
  await call('load',bundle);
  await delay(320); await call('refresh');
  let result = await call('state');
  assert.equal(result.pages.length,20, JSON.stringify(result.pages.map(page => ({ index:page.index, issue:page.issue, text:page.parts.map(part=>part.text) }))));
  assert.deepEqual(result.pages.map(page => page.notes[0]?.number), Array.from({length:20}, (_, index) => index + 1));
  await js(`(() => { const zoom = document.querySelector('.zoom-select'); zoom.value = 'fit-page'; zoom.dispatchEvent(new Event('change',{bubbles:true})); return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))) })()`);
  await call('goTo',1);
  await delay(110);
  const geometry = await js(`(() => {const target = Array.from(document.querySelectorAll('.report-prose h2')).find(item => item.textContent.includes('02'));const sheet=document.querySelectorAll('.paper-under')[1];const range=document.createRange();range.selectNodeContents(target);const drawn=range.getBoundingClientRect();const paper=sheet.getBoundingClientRect();const scale=paper.width/794;return {x:(drawn.x-paper.x)/scale,y:(drawn.y-paper.y)/scale}})()`);
  main.webContents.invalidate();
  await writeFile(join(profile,'preview.png'), (await main.webContents.capturePage(undefined,{stayAwake:true})).toPNG());
  const path = join(profile,'selection.pdf');
  assert.equal(await call('pdf',path,{ mode:'range',range:'2-5, 8, 12-15' }),path,JSON.stringify(await call('issues')));
  const checked = await pdfPage(path);
  assert.equal(checked.document.numPages,9);
  assert.match(checked.text,/Маркер отчёта\s*02/);
  assert.match(checked.text,/Кириллица \/ Latin/);
  assert.match(checked.text,/Тестовая иллюстрация/);
  assert.match(checked.text,/Сноска 2/);
  assert.ok(Math.abs(checked.page.view[2] - 595.3) < 2, `${checked.page.view}`);
  const outline = await checked.document.getOutline();
  assert.ok(outline?.length, 'PDF bookmarks');
  const annotations = await checked.page.getAnnotations();
  assert.ok(annotations.some(item => item.url === 'https://example.org/report'));
  assert.ok(annotations.some(item => item.url === 'https://example.org/evidence'));
  assert.ok(annotations.some(item => item.dest));
  const pdfMarker = checked.contents.items.find(item => item.str?.startsWith('Маркер'));
  assert.ok(Math.abs(pdfMarker.transform[4] / .75 - geometry.x) < 2.8, JSON.stringify({ geometry, pdf:pdfMarker.transform }));
  const pdfTop = (checked.page.view[3] - pdfMarker.transform[5]) / .75 - pdfMarker.height / .75;
  assert.ok(Math.abs(pdfTop - geometry.y) < 11, JSON.stringify({ geometry,pdfTop }));
  const expected = ['02','03','04','05','08','12','13','14','15'];
  for (let index = 0; index < expected.length; index++) {
    const page = await checked.document.getPage(index + 1);
    const text = collapseSpace((await page.getTextContent()).items.map(item => item.str ?? '').join(' '));
    assert.ok(text.includes(`Маркер отчёта ${expected[index]}`), `Selected page ${index + 1}`);
  }
  await checked.task.destroy();
  console.log('PDF: 9 of 20 pages in order, bookmarks, internal and external links, Cyrillic and preview coordinate match');

  const plainPath = join(profile,'without-metadata.pdf');
  assert.equal(await call('pdf',plainPath,{mode:'range',range:'2',background:false,numbers:false,footnotes:false,links:false,bookmarks:false,metadata:false,quality:'standard'}),plainPath);
  const stripped = await pdfPage(plainPath);
  assert.equal(stripped.document.numPages,1);
  assert.equal((await stripped.document.getMetadata()).info.Title,undefined);
  assert.ok(!(await stripped.page.getAnnotations()).some(item => item.subtype === 'Link'));
  assert.doesNotMatch(stripped.text,/Сноска 2|2 \/ 20/);
  await stripped.task.destroy();

  await call('save');
  const before = await call('get');
  const osr = join(profile,'portable.osr');
  assert.equal(await js(`window.desktop.saveProject(window.__polya.get(), ${JSON.stringify(osr)})`),osr);
  await new Promise(resolve => { main.webContents.once('did-finish-load',resolve); main.webContents.reload(); });
  await ready();
  const after = await call('get');
  assert.equal(after.title,before.title);
  assert.deepEqual(after.doc,before.doc);
  assert.deepEqual(after.page,before.page);
  assert.deepEqual(after.export,before.export);
  const opened = await js(`window.desktop.openProject(${JSON.stringify(osr)})`);
  assert.deepEqual(opened.doc,before.doc);
  console.log('Save: OSR round trip and complete renderer reload');

  const large = newReport('100 листов');
  large.doc.content = [section(Array.from({length:100},(_, index) => [heading(`Раздел ${index + 1}`), { type:'paragraph', content:[...textNode(line.repeat(4)), note(index + 1)] }, ...(index % 5 === 0 ? [{ type:'imageBlock', attrs:{asset:image,id:randomUUID(),width:40,name:'fixture.png'} }] : []), ...(index < 99 ? [{type:'pageBreak'}] : [])]).flat())];
  await call('load',large);
  await delay(280);
  const performance = await call('state');
  assert.equal(performance.pages.length,100);
  const samples = [];
  for (let attempt = 0; attempt < 4; attempt++) { await call('refresh'); samples.push(Math.round((await call('state')).duration)); }
  console.log(`100 pages / 100 notes / 20 images. Layout samples (ms): ${samples.join(', ')}`);

  assert.deepEqual(messages.filter(message => !message.includes('dictionaries')), [], 'renderer errors');
  app.exit(0);
}
