const { contextBridge, ipcRenderer } = require('electron');
const methods = ['list', 'load', 'save', 'remove', 'addAsset', 'assetExists', 'templates', 'saveTemplate', 'deleteTemplate', 'preference', 'openLink', 'exportPdf', 'saveProject', 'openProject', 'saveAsset', 'saveRaster'];
const api = Object.fromEntries(methods.map(name => [name, (...args) => ipcRenderer.invoke(`report:${name}`, ...args)]));
Object.assign(api, {
  testMode: process.argv.includes('--polya-test'),
  closeReady: () => ipcRenderer.send('report:closeReady'),
  languages: enabled => ipcRenderer.send('report:languages', enabled),
  onClosing: callback => ipcRenderer.on('report:closing', () => callback()),
  onOpened: callback => ipcRenderer.on('report:opened', (_event, report) => callback(report)),
  onCommand: callback => ipcRenderer.on('report:command', (_event, command) => callback(command)),
});
contextBridge.exposeInMainWorld('desktop', api);
