const { contextBridge, ipcRenderer } = require('electron');

const methods = [
  'windowTheme',
  'resume', 'register', 'signIn', 'signOut', 'preferences', 'changePassword',
  'geminiStatus', 'saveGeminiKey', 'correctReportText', 'geminiChat', 'geminiCancel', 'geminiReset', 'geminiState',
  'listCases', 'moveCases', 'createCase', 'changeCase', 'caseDashboard', 'renameCaseFolder',
  'listGraphs', 'createGraph', 'getGraph', 'saveGraph', 'exportGraph', 'organizeGraph', 'renameGraphFolder',
  'attachBoardFiles', 'getBoardFile', 'chooseBoardFiles', 'saveBoardFile', 'readBoardClipboard', 'copyBoardSelection', 'openBoardLink',
  'listEvidence', 'verifyEvidence', 'organizeEvidence', 'renameEvidenceFolder', 'listRecords', 'getRecord', 'saveRecord', 'changeRecord', 'renameRecordFolder', 'searchWorkspace',
  'listReportBookmarks', 'setReportBookmark',
  'saveCaseArchive', 'loadCaseArchive', 'backupWorkspace', 'workspacePath', 'previewDocument', 'exportDocument', 'openRecordLink', 'copyWorkspaceText',
  'chooseReportPdf', 'storeReportPdfPages', 'openReportLink', 'chooseReportImages', 'attachReportImages',
];

methods.push('transferSystematisation');
methods.push('transferHypothesis');
methods.push('transferDossier');
methods.push('windowLanguage');
const api = Object.fromEntries(methods.map((method) => [method, async (...args) => {
  const result = await ipcRenderer.invoke(`cerera:${method}`, ...args);
  if (!result.ok) throw new Error(result.message);
  return result.value;
}]));

let saveBeforeClose;
api.confirmReportSave = () => ipcRenderer.invoke('cerera:confirmReportSave');
api.onPrepareClose = (callback) => {
  saveBeforeClose = callback;
  return () => { if (saveBeforeClose === callback) saveBeforeClose = undefined; };
};
ipcRenderer.on('cerera:prepareClose', async (_event, request) => {
  let ready = false;
  try { ready = !saveBeforeClose || await saveBeforeClose(() => ipcRenderer.invoke('cerera:confirmReportSave', request)); }
  catch { ready = false; }
  finally { ipcRenderer.send('cerera:closeReady', request, ready); }
});

contextBridge.exposeInMainWorld('cerera', api);
