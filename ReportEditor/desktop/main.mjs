import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, session, shell } from 'electron';
import { mkdir, readFile, stat } from 'node:fs/promises';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { PDFDocument, PDFName } from 'pdf-lib';
import { assetInfo, atomicWrite, projectLimit, Store } from './store.mjs';
import { translate } from './localization.mjs';
const t=(source)=>translate(source, store?.preference('language')==='ru'?'ru':'en');

protocol.registerSchemesAsPrivileged([{ scheme: 'report', privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } }]);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../dist');
const testing = !app.isPackaged && process.env.POLYA_TEST === '1';
const profile = process.env.POLYA_DATA_DIR;
if (profile) app.setPath('userData', resolve(profile));
const editorUrl = 'report://app/index.html';
const pages = new Map();
let store;
let main;
let closing = false;
let pendingProject;

// Finder delivers file associations using open-file, before or after ready.
app.on('open-file', (event, path) => {
  event.preventDefault();
  if (main && !main.webContents.isLoadingMainFrame()) showProject(path);
  else pendingProject = path;
});

const mime = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png' };
const csp = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'none'";
function response(body, type, policy = csp) {
  return new Response(body, { headers: { 'Content-Type': type, 'Content-Security-Policy': policy, 'X-Content-Type-Options': 'nosniff' } });
}

async function localRequest(request) {
  const url = new URL(request.url);
  if (url.hostname !== 'app' || request.method !== 'GET') return new Response(null, { status: 404 });
  if (url.pathname.startsWith('/asset/')) {
    const asset = store.getAsset(url.pathname.slice(7));
    return asset ? response(asset.data, asset.mime, "default-src 'none'; sandbox") : new Response(null, { status: 404 });
  }
  if (url.pathname.startsWith('/print/')) {
    const html = pages.get(url.pathname);
    return html ? response(html, mime['.html'], csp.replace("script-src 'self'", "script-src 'none'")) : new Response(null, { status: 404 });
  }
  let path;
  try { path = resolve(root, `.${decodeURIComponent(url.pathname)}`); }
  catch { return new Response(null, { status: 404 }); }
  if (!path.startsWith(root + sep)) return new Response(null, { status: 404 });
  try { return response(await readFile(path), mime[extname(path)] ?? 'application/octet-stream'); }
  catch { return new Response(null, { status: 404 }); }
}

function approveExternal(input) {
  const url = new URL(input);
  if (!['http:', 'https:', 'mailto:'].includes(url.protocol)) throw new Error('Разрешены ссылки HTTP, HTTPS и mailto.');
  return shell.openExternal(url.href);
}

function safeName(title) { return String(title).replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').trim().slice(0, 150) || 'Отчёт'; }
async function pickSave(title, extension, name) {
  const { filePath, canceled } = await dialog.showSaveDialog(main, { defaultPath: `${safeName(title)}.${extension}`, filters: [{ name:t(name), extensions: [extension] }] });
  return canceled ? null : filePath;
}

async function exportPdf({ html, title, metadata, bookmarks, suggestedPath }) {
  if (typeof html !== 'string' || Buffer.byteLength(html) > 196 * 1024 * 1024) throw new Error('Разметка PDF превышает допустимый размер.');
  const path = (testing && suggestedPath) || await pickSave(title, 'pdf', 'PDF');
  if (!path) return null;
  const key = `/print/${randomUUID()}`;
  pages.set(key, html);
  const print = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  try {
    await print.loadURL(`report://app${key}`);
    const broken = await print.webContents.executeJavaScript(`Promise.all([document.fonts.ready, ...Array.from(document.images, image => image.decode().then(() => 0, () => 1))]).then(values => values.slice(1).reduce((sum, value) => sum + value, 0))`);
    if (broken) throw new Error(`Не удалось подготовить изображения к печати (${broken}).`);
    let bytes = await print.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true, displayHeaderFooter: false, generateTaggedPDF: true, generateDocumentOutline: Boolean(bookmarks), margins: { top: 0, left: 0, bottom: 0, right: 0 } });
    if (!metadata) {
      const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
      delete pdf.context.trailerInfo.Info;
      pdf.catalog.delete(PDFName.of('Metadata'));
      bytes = await pdf.save();
    }
    await atomicWrite(path, bytes);
    return path;
  } finally { pages.delete(key); print.destroy(); }
}

function registerIpc() {
  const isEditorSender = event => Boolean(main && event.sender === main.webContents
    && event.senderFrame === main.webContents.mainFrame && event.senderFrame?.url === editorUrl);
  const handlers = {
    list: query => store.list(query), load: id => store.get(id), save: report => store.save(report), remove: id => store.remove(id),
    addAsset: bytes => store.addAsset(bytes), assetExists: hash => store.hasAsset(hash),
    templates: () => store.templates(), saveTemplate: (name, kind, payload) => store.saveTemplate(name, kind, payload), deleteTemplate: id => store.deleteTemplate(id),
    preference: (key, value) => { const result=store.preference(key, value); if(key==='language'&&main)main.setTitle(t('Поля — редактор отчётов')); return result; }, openLink: approveExternal, exportPdf,
    saveProject: async (report, testPath) => {
      const path = (testing && testPath) || await pickSave(report.title, 'osr', 'Отчёт OSR');
      if (path) await store.exportReport(path, report);
      return path;
    },
    openProject: async testPath => {
      const result = testing && testPath ? { canceled: false, filePaths: [testPath] } : await dialog.showOpenDialog(main, { properties: ['openFile'], filters: [{ name: 'Отчёт OSR', extensions: ['osr'] }] });
      if (result.canceled) return null;
      return openProject(result.filePaths[0]);
    },
    saveAsset: async (hash, name) => {
      const asset = store.getAsset(hash);
      if (!asset) throw new Error('Вложение не найдено.');
      const ext = { 'image/jpeg': 'jpg', 'image/svg+xml': 'svg' }[asset.mime] ?? asset.mime.split('/')[1];
      const path = await pickSave(String(name).replace(/\.[\w-]+$/, ''), ext, 'Исходное вложение');
      if (path) await atomicWrite(path, asset.data);
      return path;
    },
    saveRaster: async (bytes, name) => {
      if (assetInfo(bytes).mime !== 'image/png') throw new Error('Не удалось подготовить PNG.');
      const path = await pickSave(String(name).replace(/\.[\w-]+$/, ''), 'png', 'PNG');
      if (path) await atomicWrite(path, bytes);
      return path;
    },
  };
  for (const [key, handler] of Object.entries(handlers)) {
    ipcMain.handle(`report:${key}`, (event, ...args) => {
      if (!isEditorSender(event)) throw new Error('Недопустимый источник команды.');
      return handler(...args);
    });
  }
  ipcMain.on('report:closeReady', event => { if (isEditorSender(event)) { closing = true; main.close(); } });
  ipcMain.on('report:languages', (event, value) => { if (isEditorSender(event) && typeof value === 'boolean') session.defaultSession.setSpellCheckerLanguages(value ? ['ru', 'en-US'].filter(language => session.defaultSession.availableSpellCheckerLanguages.includes(language)) : []); });
}

async function openProject(path) {
  if ((await stat(path)).size > projectLimit) throw new Error('Размер файла отчёта превышает 512 МБ.');
  return store.importReport(path);
}

function showProject(path) {
  if (!main || !path) return;
  void openProject(path).then(report => main.webContents.send('report:opened', report), error => dialog.showErrorBox(t('Не удалось открыть отчёт'), error.message));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_event, args) => {
    if (main?.isMinimized()) main.restore();
    main?.focus();
    showProject(args.find(argument => argument.toLowerCase().endsWith('.osr')));
  });
  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-navigate', event => event.preventDefault());
    contents.on('will-attach-webview', event => event.preventDefault());
  });
  app.whenReady().then(async () => {
    await mkdir(app.getPath('userData'), { recursive: true });
    store = new Store(join(app.getPath('userData'), 'reports.sqlite'));
    protocol.handle('report', localRequest);
    const ses = session.defaultSession;
    ses.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (_details, done) => done({ cancel: true }));
    ses.setPermissionCheckHandler((_contents, permission, origin) => permission === 'local-fonts' && origin === 'report://app');
    ses.setPermissionRequestHandler((contents, permission, done) => done(permission === 'local-fonts' && contents === main?.webContents));
    ses.setSpellCheckerDictionaryDownloadURL('report://app/dictionaries/');
    registerIpc();
    Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([
      { role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' },
    ]) : null);
    main = new BrowserWindow({ width: 1366, height: 900, minWidth: 860, minHeight: 590, show: !testing, icon: join(dirname(fileURLToPath(import.meta.url)), process.platform === 'win32' ? 'assets/icon.ico' : 'assets/icon.png'), title: t('Поля — редактор отчётов'), backgroundColor: '#eef0f3', webPreferences: { preload: join(dirname(fileURLToPath(import.meta.url)), 'preload.cjs'), sandbox: true, nodeIntegration: false, contextIsolation: true, spellcheck: true, backgroundThrottling: !testing, offscreen: testing, additionalArguments: testing ? ['--polya-test'] : [] } });
    main.on('close', event => { if (!closing) { event.preventDefault(); main.webContents.send('report:closing'); } });
    main.webContents.on('context-menu', (_event, params) => {
      if (!params.isEditable) return;
      const items = params.dictionarySuggestions.slice(0, 5).map(label => ({ label, click: () => main.webContents.replaceMisspelling(label) }));
      if (items.length) items.push({ type: 'separator' });
      items.push({ role: 'cut', label: t('Вырезать') }, { role: 'copy', label: t('Копировать') }, { role: 'paste', label: t('Вставить') }, { role: 'pasteAndMatchStyle', label: t('Вставить без оформления') }, { type: 'separator' }, { label: t('Вставить ссылку'), click: () => main.webContents.send('report:command', 'link') }, { label: t('Оформить как цитату'), click: () => main.webContents.send('report:command', 'quote') });
      Menu.buildFromTemplate(items).popup({ window: main });
    });
    await main.loadURL(editorUrl);
    showProject(pendingProject ?? process.argv.find(argument => argument.toLowerCase().endsWith('.osr')));
    pendingProject = undefined;
    if (testing) await import('../tests/desktop-run.mjs').then(module => module.run({ app, main, store, profile }));
  }).catch(error => { console.error(error); app.exit(1); });
}
app.on('window-all-closed', () => app.quit());
