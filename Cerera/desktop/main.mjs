import { app, BrowserWindow, clipboard, ClipboardItem, dialog, ipcMain, Menu, nativeTheme, protocol, session, safeStorage, shell } from 'electron';
import { randomUUID } from 'node:crypto';
import { open, readFile, rename, stat, unlink } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Accounts } from './accounts.mjs';
import { deviceProtection } from './device-protection.mjs';
import { boardClipboardType, readBoardClipboard } from './board-clipboard.mjs';
import { boardUrl, maxBoardFileSize, maxBoardFiles, validateBoardFiles } from './board-assets.mjs';
import { transaction } from './database.mjs';
import { correctText, geminiKey, saveGeminiKey } from './gemini.mjs';
import { GeminiWorkspace } from './gemini-workspace.mjs';
import { createEditorLibrary, editorLibraryPaths } from './report-editor-library.mjs';
import { InputError } from './investigations.mjs';
import { copyCaseResources, createBackup, exportCase, importCase, maxArchiveSize, restoreBackup } from './workspace-archive.mjs';
import { escapeHtml, renderDocument } from './workspace-documents.mjs';
import reportPage from './report-page.json' with { type: 'json' };
import { translate } from './localization.mjs';
let uiLanguage='en';
const t=(source,...args)=>translate(source,uiLanguage,...args);

const root = fileURLToPath(new URL('../dist/', import.meta.url));
const entry = 'cerera://app/index.html';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };

app.setName('Cerera');
app.commandLine.appendSwitch('disable-background-networking');
if (process.env.CERERA_DATA_DIR) {
  const dataDirectory = resolve(process.env.CERERA_DATA_DIR);
  mkdirSync(dataDirectory, { recursive: true });
  app.setPath('userData', dataDirectory);
}
app.enableSandbox();
protocol.registerSchemesAsPrivileged([
  { scheme: 'cerera', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

let window;
let accounts;
let gemini;
const printRequests = new Map();
let livePreview;

function isAppSender(event) {
  return Boolean(window && event.sender === window.webContents && event.senderFrame === window.webContents.mainFrame && event.senderFrame?.url === entry);
}

async function writeExport(path, contents) {
  const temp = join(dirname(path), `.cerera-${randomUUID()}.tmp`);
  try {
    const file = await open(temp, 'wx');
    try {
      for await (const chunk of contents) await file.writeFile(chunk);
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temp, path);
  } catch (error) {
    await unlink(temp).catch(() => {});
    throw error;
  }
}

function* portableGraph(graph, caseId, assets) {
  const body = JSON.stringify({ app: 'Cerera', version: 2, title: graph.title, ...graph.snapshot }, null, 2);
  yield `${body.slice(0, -2)},\n  "attachments": [`;
  const ids = new Set(graph.snapshot.nodes.flatMap((node) => node.assetId ? [node.assetId] : []));
  let separator = '\n    ';
  for (const id of ids) {
    const { data, ...metadata } = assets.get(caseId, id);
    yield `${separator}${JSON.stringify({ ...metadata, base64: data.toString('base64') })}`;
    separator = ',\n    ';
  }
  yield `${ids.size ? '\n  ' : ''}]\n}\n`;
}

async function exportGraph(caseId, graphId, format, data) {
  const { graphs } = accounts.requireSession();
  const graph = graphs.get(caseId, graphId);
  const descriptions = { json: 'Cerera graph', svg: 'SVG image', png: 'PNG image' };
  if (typeof format !== 'string' || !Object.hasOwn(descriptions, format)) throw new InputError('Choose a supported export format.');
  let content;
  if (format !== 'json') {
    if (typeof data !== 'string' || !data.length || data.length > 36_000_000) throw new InputError('The image is too large to export.');
    if (format === 'svg' && !data.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')) throw new InputError('Could not generate the SVG image.');
    content = format === 'png' ? Buffer.from(data, 'base64') : data;
    if (format === 'png' && content.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw new InputError('Could not generate the PNG image.');
  }
  const safeName = graph.title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '');
  const result = await dialog.showSaveDialog(window, {
    title: t('Export graph'), defaultPath: join(app.getPath('documents'), `Cerera - ${safeName}.${format}`),
    filters: [{ name: descriptions[format], extensions: [format] }],
  });
  if (result.canceled || !result.filePath) return false;
  await writeExport(result.filePath, format === 'json' ? portableGraph(graph, caseId, graphs.assets) : [content]);
  return true;
}

async function chooseBoardFiles(caseId, imageOnly = false) {
  const { graphs } = accounts.requireSession();
  graphs.ensureCase(caseId);
  const result = await dialog.showOpenDialog(window, {
    title: imageOnly ? t('Add images to report') : t('Attach files to the board'), properties: ['openFile', 'multiSelections'],
    ...(imageOnly ? { filters: [{ name: 'Image files', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }] } : {}),
  });
  if (result.canceled || !result.filePaths.length) return [];
  if (result.filePaths.length > maxBoardFiles) throw new InputError('Choose up to 8 files at a time.');
  const stats = await Promise.all(result.filePaths.map((path) => stat(path)));
  validateBoardFiles(stats.map((entry) => ({ size: entry.isFile() ? entry.size : 0 })));
  const files = [];
  for (const path of result.filePaths) files.push({ name: basename(path), data: await readFile(path) });
  return graphs.assets.add(caseId, files, imageOnly);
}

async function chooseReportPdf(caseId) {
  accounts.requireSession().graphs.ensureCase(caseId);
  const result = await dialog.showOpenDialog(window, { title: t('Import PDF into report'), properties: ['openFile'], filters: [{ name: 'PDF document', extensions: ['pdf'] }] });
  if (result.canceled || !result.filePaths[0]) return null;
  const path = result.filePaths[0];
  const entry = await stat(path);
  if (!entry.isFile() || entry.size === 0 || entry.size > maxBoardFileSize) throw new InputError('Choose a PDF file of up to 25 MB.');
  const data = await readFile(path);
  if (data.length > maxBoardFileSize || data.subarray(0, 1024).indexOf('%PDF-') === -1) throw new InputError('This file is not a supported PDF.');
  return { name: basename(path), data };
}

function storeReportPdfPages(caseId, files) {
  const { graphs } = accounts.requireSession();
  const owner = graphs.ensureCase(caseId);
  if (!Array.isArray(files) || !files.length || files.length > reportPage.maxPages || files.some((file) => !(file?.data instanceof Uint8Array))
    || files.reduce((total, file) => total + file.data.byteLength, 0) > 32_000_000) throw new InputError('Choose a smaller PDF for this report.');
  return transaction(graphs.db, () => files.map((file) => {
    const item = graphs.assets.insert(owner, file);
    if (!item.mime.startsWith('image/')) throw new InputError('Could not read an imported PDF page.');
    return item;
  }));
}

async function saveBoardFile(caseId, id) {
  const { name, data } = accounts.requireSession().graphs.assets.get(caseId, id);
  const result = await dialog.showSaveDialog(window, { title: t('Save attachment'), defaultPath: join(app.getPath('documents'), name) });
  if (result.canceled || !result.filePath) return false;
  await writeExport(result.filePath, [data]);
  return true;
}

function outputName(value) {
  return value.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '') || 'Untitled';
}

async function outputPath(title, path, name, extension) {
  const result = await dialog.showSaveDialog(window, { title:t(title), defaultPath: join(app.getPath('documents'), path), filters: [{ name:t(name), extensions: [extension] }] });
  return result.canceled ? undefined : result.filePath;
}

async function archiveInput(title, name, extension) {
  const result = await dialog.showOpenDialog(window, { title:t(title), properties: ['openFile'], filters: [{ name:t(name), extensions: [extension] }] });
  if (result.canceled || !result.filePaths[0]) return null;
  const path = result.filePaths[0];
  const existing = await stat(path);
  if (!existing.isFile() || existing.size > maxArchiveSize) throw new InputError('Choose a Cerera archive of 160 MB or less.');
  const bytes = await readFile(path);
  if (bytes.length > maxArchiveSize) throw new InputError('Choose a Cerera archive of 160 MB or less.');
  return bytes;
}

async function saveCaseArchive(caseId) {
  const { graphs } = accounts.requireSession();
  const item = graphs.cases.get(caseId);
  const path = await outputPath('Export investigation', `Cerera - ${outputName(item.title)}.cerera-case`, 'Cerera investigation', 'cerera-case');
  if (!path) return false;
  await writeExport(path, [exportCase(graphs, item.id)]);
  return true;
}

async function loadCaseArchive() {
  const { graphs } = accounts.requireSession();
  const bytes = await archiveInput('Import investigation', 'Cerera investigation', 'cerera-case');
  return bytes ? importCase(graphs, bytes) : null;
}

async function backupWorkspace(mode, password) {
  const { graphs } = accounts.requireSession();
  if (mode === 'restore') {
    const bytes = await archiveInput('Restore workspace from backup', 'Encrypted Cerera backup', 'cerera-backup');
    return bytes ? restoreBackup(graphs, bytes, password) : null;
  }
  if (mode !== 'save') throw new InputError('Choose a valid backup action.');
  const path = await outputPath('Back up workspace', 'Cerera workspace.cerera-backup', 'Encrypted Cerera backup', 'cerera-backup');
  if (!path) return false;
  await writeExport(path, [await createBackup(graphs, password)]);
  return true;
}

async function printDocument(content) {
  const token = randomUUID();
  printRequests.set(token, content.html);
  const printer = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false } });
  printer.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  printer.webContents.on('will-navigate', (event) => event.preventDefault());
  try {
    await printer.loadURL(`cerera://app/print/${token}`);
    const { numbering, header, footer } = content.layout;
    const style = 'width:100%;padding:0 12mm;color:#777;font:9px sans-serif;display:flex;justify-content:space-between;';
    return await printer.webContents.printToPDF({
      pageSize: 'A4', preferCSSPageSize: true, printBackground: true, generateDocumentOutline: true,
      displayHeaderFooter: Boolean(numbering || header || footer),
      headerTemplate: `<div style="${style}"><span>${escapeHtml(header)}</span></div>`,
      footerTemplate: `<div style="${style}"><span>${escapeHtml(footer)}</span>${numbering ? '<span><span class="pageNumber"></span> / <span class="totalPages"></span></span>' : ''}</div>`,
    });
  } finally {
    printRequests.delete(token);
    printer.destroy();
  }
}

async function exportDocument(caseId, id, format, diagrams) {
  const { graphs } = accounts.requireSession();
  const item = graphs.records.get(caseId, id);
  const extensions = { html: 'html', markdown: 'md', pdf: 'pdf' };
  if (!Object.hasOwn(extensions, format)) throw new InputError('Choose a valid document format.');
  const content = renderDocument(caseId, item, graphs, diagrams, format !== 'markdown',uiLanguage);
  const extension = extensions[format];
  const path = await outputPath('Export document', `Cerera - ${outputName(item.title)}.${extension}`, format.toUpperCase(), extension);
  if (!path) return false;
  await writeExport(path, [format === 'pdf' ? await printDocument(content) : content[format]]);
  return true;
}

function registerHandlers() {
  const commands = {
    windowLanguage:(language)=>{if(language==='en'||language==='ru')uiLanguage=language;},
    windowTheme: (theme) => {
      if (!['system', 'light', 'dark'].includes(theme)) throw new InputError('Choose a valid theme.');
      nativeTheme.themeSource = theme;
      updateWindowTheme();
    },
    resume: () => accounts.resume(),
    register: (input) => accounts.register(input),
    signIn: (input) => accounts.signIn(input),
    signOut: () => { gemini.cancel(); livePreview = undefined; return accounts.signOut(); },
    preferences: (input) => accounts.preferences(input),
    changePassword: (input) => accounts.changePassword(input),
    geminiStatus: () => Boolean(geminiKey(accounts.requireSession())),
    saveGeminiKey: (key) => saveGeminiKey(accounts.requireSession(), key),
    geminiChat: (input) => gemini.send(input),
    geminiState: () => gemini.state(),
    geminiCancel: () => { accounts.requireSession(); gemini.cancel(); },
    geminiReset: () => { accounts.requireSession(); gemini.reset(); },
    correctReportText: async (sample) => {
      const owner = accounts.requireSession();
      const corrected = await correctText(geminiKey(owner), sample);
      if (accounts.requireSession() !== owner) throw new InputError('The active profile changed.');
      return corrected;
    },
    listCases: () => accounts.requireSession().cases.list(),
    moveCases: (positions) => accounts.requireSession().cases.moveMany(positions),
    createCase: (input) => accounts.requireSession().cases.create(input),
    renameCaseFolder: (from, to) => accounts.requireSession().cases.renameFolder(from, to),
    changeCase: (id, operation, input) => {
      const { cases, graphs } = accounts.requireSession();
      return cases.change(id, operation, input, (source, target) => copyCaseResources(graphs, source, target));
    },
    caseDashboard: (id) => {
      const { cases, graphs } = accounts.requireSession();
      const counts = graphs.records.counts(id);
      return { ...cases.dashboard(id), graphs: graphs.list(id), counts };
    },
    listGraphs: (caseId) => accounts.requireSession().graphs.list(caseId),
    createGraph: (caseId, title) => accounts.requireSession().graphs.create(caseId, title),
    getGraph: (caseId, id) => accounts.requireSession().graphs.get(caseId, id),
    saveGraph: (caseId, id, input) => accounts.requireSession().graphs.save(caseId, id, input),
    organizeGraph: (caseId, id, input) => accounts.requireSession().graphs.organize(caseId, id, input),
    renameGraphFolder: (caseId, from, to) => accounts.requireSession().graphs.renameFolder(caseId, from, to),
    attachBoardFiles: (caseId, files) => accounts.requireSession().graphs.assets.add(caseId, files),
    attachReportImages: (caseId, files) => accounts.requireSession().graphs.assets.add(caseId, files, true),
    getBoardFile: (caseId, id) => accounts.requireSession().graphs.assets.get(caseId, id),
    chooseBoardFiles,
    chooseReportImages: (caseId) => chooseBoardFiles(caseId, true),
    chooseReportPdf,
    storeReportPdfPages,
    saveBoardFile,
    listEvidence: (caseId) => accounts.requireSession().graphs.assets.list(caseId),
    organizeEvidence: (caseId, id, input) => accounts.requireSession().graphs.assets.organize(caseId, id, input),
    renameEvidenceFolder: (caseId, from, to) => accounts.requireSession().graphs.assets.renameFolder(caseId, from, to),
    verifyEvidence: (caseId, id) => accounts.requireSession().graphs.assets.verify(caseId, id),
    listRecords: (caseId, kind) => accounts.requireSession().graphs.records.list(caseId, kind),
    getRecord: (caseId, id) => accounts.requireSession().graphs.records.get(caseId, id),
    listReportBookmarks: () => accounts.requireSession().graphs.records.reportBookmarks(),
    setReportBookmark: (caseId, id, enabled) => accounts.requireSession().graphs.records.setReportBookmark(caseId, id, enabled),
    saveRecord: (caseId, kind, id, input) => accounts.requireSession().graphs.records.save(caseId, kind, id, input),
    transferSystematisation: (caseId, id, targetId) => accounts.requireSession().graphs.records.transferSystematisation(caseId, id, targetId,uiLanguage),
    transferHypothesis: (caseId, id, targetId) => accounts.requireSession().graphs.records.transferHypothesis(caseId, id, targetId,uiLanguage),
    transferDossier: (caseId, id, targetId, diagrams) => accounts.requireSession().graphs.records.transferDossier(caseId, id, targetId, uiLanguage, diagrams),
    changeRecord: (caseId, id, action) => accounts.requireSession().graphs.records.change(caseId, id, action),
    renameRecordFolder: (caseId, kind, from, to) => accounts.requireSession().graphs.records.renameFolder(caseId, kind, from, to),
    searchWorkspace: (query, caseId) => accounts.requireSession().graphs.records.search(query, caseId),
    saveCaseArchive,
    loadCaseArchive,
    backupWorkspace,
    workspacePath: () => { accounts.requireSession(); return app.getPath('userData'); },
    previewDocument: (caseId, id, diagrams) => {
      const { graphs } = accounts.requireSession();
      const html = renderDocument(caseId, graphs.records.get(caseId, id), graphs, diagrams,true,uiLanguage).html;
      livePreview = { token: randomUUID(), html };
      return `cerera://app/preview/${livePreview.token}`;
    },
    exportDocument,
    openRecordLink: (caseId, id) => {
      const item = accounts.requireSession().graphs.records.get(caseId, id);
      if (item.deletedAt || !item.fields.url) throw new InputError('No web link is available for this record.');
      return shell.openExternal(boardUrl(item.fields.url));
    },
    openReportLink: (caseId, url) => {
      accounts.requireSession().graphs.ensureCase(caseId);
      return shell.openExternal(boardUrl(url));
    },
    copyWorkspaceText: (value) => {
      accounts.requireSession();
      if (typeof value !== 'string' || value.length > 20000) throw new InputError('This selection is too large to copy.');
      return clipboard.writeText(value);
    },
    readBoardClipboard: () => { accounts.requireSession(); return readBoardClipboard(clipboard); },
    copyBoardSelection: (token) => {
      accounts.requireSession();
      if (typeof token !== 'string' || !/^[0-9a-f-]{36}$/.test(token)) throw new InputError('Invalid board clipboard selection.');
      return clipboard.write([new ClipboardItem({ [boardClipboardType]: token })]);
    },
    openBoardLink: (caseId, graphId, id) => {
      const graph = accounts.requireSession().graphs.get(caseId, graphId);
      const link = graph.snapshot.nodes.find((node) => node.id === id && (node.kind === 'link' || node.kind === 'label') && node.url);
      if (!link) throw new InputError('Link not found on this board.');
      return shell.openExternal(boardUrl(link.url));
    },
    exportGraph,
  };
  let queue = Promise.resolve();
  for (const [name, command] of Object.entries(commands)) {
    ipcMain.handle(`cerera:${name}`, (event, ...args) => {
      if (!isAppSender(event)) {
        return { ok: false, message: t('Request denied.') };
      }
      const serialized = !['correctReportText', 'geminiChat', 'geminiCancel'].includes(name);
      const result = (serialized ? queue : Promise.resolve()).then(async () => {
        try {
          return { ok: true, value: await command(...args) };
        } catch (error) {
          if (error instanceof InputError) return { ok: false, message: error.message };
          console.error(`Cerera storage operation failed (${name}):`, error.code ?? error.name);
          return { ok: false, message: t('Cerera could not access local storage. Check available disk space and try again.') };
        }
      });
      if (serialized) queue = result.catch(() => {});
      return result;
    });
  }
}

function updateWindowTheme() {
  if (process.platform === 'win32' && window && !window.isDestroyed()) {
    window.setTitleBarOverlay({ color: '#00000000', symbolColor: nativeTheme.shouldUseDarkColors ? '#ededed' : '#292929', height: 52 });
  }
}
nativeTheme.on('updated', updateWindowTheme);

function createWindow() {
  window = new BrowserWindow({
    width: 1380, height: 900, minWidth: 650, minHeight: 560,
    show: false, autoHideMenuBar: true, title: t('Cerera'),
    icon: fileURLToPath(new URL(process.platform === 'win32' ? './assets/icon.ico' : './assets/icon.png', import.meta.url)),
    ...(process.platform === 'win32' ? {
      titleBarStyle: 'hidden',
      titleBarOverlay: { color: '#00000000', symbolColor: nativeTheme.shouldUseDarkColors ? '#ededed' : '#292929', height: 52 },
      backgroundMaterial: 'acrylic', backgroundColor: '#00000000',
    } : {}),
    webPreferences: {
      preload: fileURLToPath(new URL('./preload.cjs', import.meta.url)),
      contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false,
    },
  });
  if (process.platform !== 'darwin') window.removeMenu();
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.webContents.on('will-attach-webview', (event) => event.preventDefault());
  const current = window;
  let closeAllowed = false;
  let closePending = null;
  let closeSequence = 0;
  let closeTimeout;
  let reportPromptOpen = false;
  const armCloseTimeout = () => {
    closeTimeout = setTimeout(async () => {
      closePending = null;
      reportPromptOpen = true;
      try {
        const { response } = await dialog.showMessageBox(current, {
          type: 'warning', message: t('Cerera could not confirm that all changes are saved.'),
          buttons: [t('Keep Cerera open'), t('Close anyway')], defaultId: 0, cancelId: 0,
        });
        if (response === 1 && !current.isDestroyed()) { closeAllowed = true; current.close(); }
      } finally { reportPromptOpen = false; }
    }, 6000);
  };
  const closeReady = (event, request, ready) => {
    if (!isAppSender(event) || closePending !== request) return;
    clearTimeout(closeTimeout);
    closePending = null;
    if (ready === true) {
      closeAllowed = true;
      current.close();
    }
  };
  ipcMain.handle('cerera:confirmReportSave', async (event, request) => {
    if (!isAppSender(event) || reportPromptOpen || closePending !== (request ?? null)) return 'cancel';
    const closing = closePending !== null;
    reportPromptOpen = true;
    if (closing) clearTimeout(closeTimeout);
    try {
      const { response } = await dialog.showMessageBox(current, {
        type: 'question', title: t('Cerera'), message: t('Сохранить изменения в отчёте?'),
        detail: closing ? t('В отчёте есть несохранённые изменения.') : t('Сохраните черновик, если хотите вернуться к нему позже.'),
        buttons: [t('Сохранить'), closing ? t('Выйти без сохранения') : t('Не сохранять'), t('Отмена')],
        defaultId: 0, cancelId: 2, noLink: true,
      });
      return ['save', 'discard', 'cancel'][response] ?? 'cancel';
    } finally {
      reportPromptOpen = false;
      if (closing && closePending === request && !current.isDestroyed()) armCloseTimeout();
    }
  });
  ipcMain.on('cerera:closeReady', closeReady);
  current.on('close', (event) => {
    if (closeAllowed || current.webContents.getURL() !== entry || current.webContents.isCrashed()) return;
    event.preventDefault();
    if (closePending !== null || reportPromptOpen) return;
    closePending = ++closeSequence;
    current.webContents.send('cerera:prepareClose', closePending);
    armCloseTimeout();
  });
  current.on('closed', () => {
    clearTimeout(closeTimeout);
    ipcMain.removeListener('cerera:closeReady', closeReady);
    ipcMain.removeHandler('cerera:confirmReportSave');
  });
  window.once('ready-to-show', () => window?.show());
  window.on('closed', () => { window = null; });
  window.loadURL(entry).catch(() => {
    dialog.showErrorBox(t('Cerera'), t('The interface could not load. Build the app with npm run build before starting it.'));
    app.quit();
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.whenReady().then(async () => {
    if (process.platform === 'darwin') Menu.setApplicationMenu(Menu.buildFromTemplate([
      { role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' },
    ]));
    protocol.handle('cerera', async (request) => {
      const url = new URL(request.url);
      const document = url.host === 'app' && /^\/(print|preview)\/([\w-]+)$/.exec(url.pathname);
      if (document) {
        const [, mode, token] = document;
        const html = mode === 'print' ? printRequests.get(token) : livePreview?.token === token ? livePreview.html : null;
        return html ? new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }) : new Response(null, { status: 404 });
      }
      if (url.host !== 'app' || !/^\/(index\.html|assets\/(?:pdf\/(?:cmaps|standard_fonts|wasm|iccs)\/)?[\w.-]+)$/.test(url.pathname)
        || url.pathname.split('/').some((part) => part === '..' || part === '.')) {
        return new Response(null, { status: 404 });
      }
      try {
        const data = await readFile(join(root, url.pathname.slice(1)));
        return new Response(data, { headers: { 'Content-Type': types[extname(url.pathname)] ?? 'application/octet-stream' } });
      } catch {
        return new Response(null, { status: 404 });
      }
    });
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    session.defaultSession.webRequest.onBeforeRequest((details, callback) => callback({ cancel: /^(https?|wss?):/i.test(details.url) }));
    accounts = new Accounts(app.getPath('userData'), deviceProtection(safeStorage));
    const editor = await createEditorLibrary(editorLibraryPaths(app.getPath('appData'), process.env.POLYA_DATA_DIR, Boolean(process.env.CERERA_DATA_DIR)));
    gemini = new GeminiWorkspace(() => accounts.requireSession(), editor);
    registerHandlers();
    createWindow();
  }).catch(() => {
    dialog.showErrorBox(t('Cerera'), t('Cerera could not initialize local storage. Check permissions and available disk space.'));
    app.quit();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => accounts?.close());
}
