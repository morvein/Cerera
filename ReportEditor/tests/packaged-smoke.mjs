import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import manifest from '../package.json' with { type: 'json' };

await mkdir('.verify', { recursive: true });
const profile = await mkdtemp(join(resolve('.verify'), 'packaged-'));
const executable = process.env.POLYA_TEST_EXECUTABLE ?? resolve(process.platform === 'darwin'
  ? `release/${process.arch === 'arm64' ? 'mac-arm64' : 'mac'}/Polya.app/Contents/MacOS/Polya`
  : process.platform === 'linux'
    ? `release/${process.arch === 'arm64' ? 'linux-arm64-unpacked' : 'linux-unpacked'}/cerera-report-editor`
    : 'release/win-unpacked/Polya.exe');
assert.ok((await stat(executable)).isFile());
const child = spawn(executable, ['--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1'], {
  env: { ...process.env, POLYA_DATA_DIR:profile },
  stdio:'ignore', windowsHide:true,
});
let socket;
try {
  let port;
  for (let attempt = 0; attempt < 100 && !port; attempt++) {
    const active = await readFile(join(profile,'DevToolsActivePort'),'utf8').catch(() => '');
    port = active.split(/\r?\n/)[0];
    if (!port) await delay(100);
  }
  assert.ok(port, 'Packaged executable launches and exposes a local test endpoint');
  let target;
  for (let attempt = 0; attempt < 100 && !target; attempt++) {
    const response = await fetch(`http://127.0.0.1:${port}/json/list`);
    target = (await response.json()).find(page => page.url === 'report://app/index.html');
    if (!target) await delay(100);
  }
  assert.ok(target?.webSocketDebuggerUrl);
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.addEventListener('open',resolve,{once:true}); socket.addEventListener('error',reject,{once:true}); });
  let sequence = 0;
  function call(method, params = {}) {
    return new Promise((resolve,reject) => {
      const id = ++sequence;
      const timeout = setTimeout(() => { socket.removeEventListener('message', receive); reject(new Error(`${method} timed out`)); },4000);
      function receive(message) {
        const result = JSON.parse(message.data);
        if (result.id !== id) return;
        clearTimeout(timeout);
        socket.removeEventListener('message',receive);
        if (result.error) reject(new Error(result.error.message));
        else resolve(result.result);
      }
      socket.addEventListener('message',receive);
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  let ready = false;
  for (let attempt = 0; attempt < 80 && !ready; attempt++) {
    const result = await call('Runtime.evaluate',{ expression:`Boolean(document.querySelector('.paper-under') && /Новый отчёт|New report/.test(document.querySelector('.report-prose')?.textContent ?? '') && window.desktop?.testMode === false)`, returnByValue:true });
    ready = result.result.value;
    if (!ready) await delay(100);
  }
  assert.equal(ready,true,'The packaged build renders the report editor with its production preload');
  assert.ok((await stat(join(profile,'reports.sqlite'))).isFile());
  console.log('Packaged report editor: app loaded, first A4 sheet displayed, and a local SQLite library initialized.');
} finally { socket?.close(); child.kill(); }
