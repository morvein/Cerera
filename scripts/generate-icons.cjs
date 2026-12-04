// Run with Cerera/node_modules/.bin/electron scripts/generate-icons.cjs.
// Uses the installed Chromium SVG renderer; no image service is required.
const { app, BrowserWindow } = require('electron');
const { mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');

const root = resolve(__dirname, '..');
app.setPath('userData', join(root, '.verification', 'icon-renderer'));
app.enableSandbox();
app.whenReady().then(async () => {
  let window;
  try {
    const svg = readFileSync(join(root, 'assets/cerera-fragment.svg'), 'utf8');
    // Keep the supplied mark intact, including its transparent background.
    const artwork = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">${svg.replace('<svg ', '<svg x="56" y="56" width="912" height="912" ')}</svg>`;
    window = new BrowserWindow({ width: 1024, height: 1024, useContentSize: true, show: false, transparent: true, backgroundColor: '#00000000',
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, offscreen: true } });
    await window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`<style>html,body{margin:0;width:1024px;height:1024px;overflow:hidden;background:transparent}</style>${artwork}`)}`);
    window.webContents.setFrameRate(60);
    await window.webContents.executeJavaScript('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    const image = await window.webContents.capturePage();
    if (image.isEmpty()) throw new Error('SVG renderer returned an empty image.');
    const png = size => image.resize({ width: size, height: size, quality: 'best' }).toPNG();

    const makeIco = source => {
      const sizes = [16, 24, 32, 48, 64, 128, 256];
      const images = sizes.map(size => source.resize({ width: size, height: size, quality: 'best' }).toPNG());
      const header = Buffer.alloc(6 + 16 * sizes.length);
      header.writeUInt16LE(1, 2);
      header.writeUInt16LE(sizes.length, 4);
      let offset = header.length;
      images.forEach((bytes, index) => {
        const start = 6 + index * 16;
        header[start] = header[start + 1] = sizes[index] === 256 ? 0 : sizes[index];
        header.writeUInt16LE(1, start + 4);
        header.writeUInt16LE(32, start + 6);
        header.writeUInt32LE(bytes.length, start + 8);
        header.writeUInt32LE(offset, start + 12);
        offset += bytes.length;
      });
      return Buffer.concat([header, ...images]);
    };
    const chunks = [['ic08', 256], ['ic09', 512], ['ic10', 1024]].map(([type, size]) => {
      const bytes = png(size);
      const entry = Buffer.alloc(8);
      entry.write(type);
      entry.writeUInt32BE(8 + bytes.length, 4);
      return Buffer.concat([entry, bytes]);
    });
    const icnsHeader = Buffer.alloc(8);
    icnsHeader.write('icns');
    icnsHeader.writeUInt32BE(8 + chunks.reduce((sum, chunk) => sum + chunk.length, 0), 4);
    const icns = Buffer.concat([icnsHeader, ...chunks]);
    for (const component of ['Cerera', 'ReportEditor']) {
      for (const directory of ['desktop/assets', 'build']) mkdirSync(join(root, component, directory), { recursive: true });
      writeFileSync(join(root, component, 'desktop/assets/icon.png'), png(256));
      writeFileSync(join(root, component, 'build/icon.png'), png(1024));
      writeFileSync(join(root, component, 'build/icon.icns'), icns);
    }
    const shortcutArtwork = artwork.replaceAll('#000', '#fff');
    await window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`<style>html,body{margin:0;width:1024px;height:1024px;overflow:hidden;background:transparent}</style>${shortcutArtwork}`)}`);
    await window.webContents.executeJavaScript('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    const shortcutImage = await window.webContents.capturePage();
    if (shortcutImage.isEmpty()) throw new Error('Shortcut renderer returned an empty image.');
    // Windows must use the same white mark for shortcuts, EXEs and taskbar windows.
    const windowsIcon = makeIco(shortcutImage);
    for (const component of ['Cerera', 'ReportEditor']) {
      writeFileSync(join(root, component, 'build/icon.ico'), windowsIcon);
      writeFileSync(join(root, component, 'desktop/assets/icon.ico'), windowsIcon);
    }
    writeFileSync(join(root, 'Cerera/build/shortcut-white.ico'), windowsIcon);
    console.log('Generated application icons with a shared white Windows icon on a transparent background.');
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    window?.destroy();
    app.quit();
  }
});
