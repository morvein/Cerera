const assert = require('node:assert/strict');
const { mkdtempSync, readFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright');

const root = path.resolve(__dirname, '..');
let executablePath = process.env.CERERA_TEST_EXECUTABLE;
if (!executablePath && process.argv.includes('--packaged')) {
  if (process.platform === 'win32') {
    const build = readFileSync(path.join(root, 'release/active-build.txt'), 'utf8').trim();
    assert.match(build, /^build-[0-9A-Za-z.-]+$/);
    executablePath = path.join(root, 'release', build, 'Cerera-win32-x64/Cerera.exe');
  } else if (process.platform === 'darwin') {
    executablePath = path.join(root, 'release', process.arch === 'arm64' ? 'mac-arm64' : 'mac', 'Cerera.app/Contents/MacOS/Cerera');
  } else {
    executablePath = path.join(root, 'release', process.arch === 'arm64' ? 'linux-arm64-unpacked' : 'linux-unpacked', 'cerera');
  }
}
const packaged = Boolean(executablePath);
executablePath ??= require('electron');
const profile = mkdtempSync(path.join(tmpdir(), 'cerera-security-'));
const password = 'Only a temporary test password';
let app;

(async () => {
  try {
    app = await _electron.launch({
      executablePath,
      args: packaged ? [] : [root], cwd: root, env: { ...process.env, CERERA_DATA_DIR: profile, POLYA_DATA_DIR: '' }, timeout: 30000,
    });
    const page = await app.firstWindow();
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.getByRole('heading', { name: 'Welcome back' }).waitFor();
    assert.equal(app.windows().length, 1, 'Only the main Cerera window opens');
    const prefs = await app.evaluate(({ BrowserWindow }) => {
      const { sandbox, contextIsolation, nodeIntegration } = BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences();
      return { sandbox, contextIsolation, nodeIntegration };
    });
    assert.deepEqual(prefs, { sandbox: true, contextIsolation: true, nodeIntegration: false });
    await page.getByRole('button', { name: 'Create local account' }).click();
    await page.locator('[name=username]').fill('SecurityCheck');
    await page.locator('[name=password]').fill(password);
    await page.locator('[name=confirmation]').fill(password);
    await page.getByRole('button', { name: 'Create account', exact: true }).click();
    await page.getByRole('heading', { name: 'Investigations', exact: true }).waitFor();
    const result = await page.evaluate(async () => {
      const item = await window.cerera.createCase({ title: 'Isolated verification' });
      const record = await window.cerera.saveRecord(item.id, 'source', null, { title: 'Saved source' });
      const reopened = await window.cerera.getRecord(item.id, record.id);
      let rejected = false;
      try { await window.cerera.openReportLink(item.id, 'file:///C:/Windows'); } catch { rejected = true; }
      return { caseId: item.id, title: reopened.title, rejected };
    });
    assert.equal(result.title, 'Saved source');
    assert.equal(result.rejected, true);
    await page.reload();
    await page.getByRole('heading', { name: 'Investigations', exact: true }).waitFor();
    assert.equal((await page.evaluate(() => window.cerera.listCases())).length, 1);
    await page.evaluate(() => window.cerera.signOut());
    assert.equal(await page.evaluate(() => window.cerera.resume()), null);
    assert.equal(await page.evaluate(async () => {
      try { await window.cerera.listCases(); return false; } catch { return true; }
    }), true);
    await page.evaluate(password => window.cerera.register({ username: 'OtherCheck', password, confirmPassword: password }), password);
    assert.deepEqual(await page.evaluate(() => window.cerera.listCases()), []);
    assert.equal(await page.evaluate(async id => {
      try { await window.cerera.caseDashboard(id); return false; } catch { return true; }
    }, result.caseId), true);
    await page.evaluate(() => window.cerera.signOut());
    await page.reload();
    await page.getByRole('heading', { name: 'Welcome back' }).waitFor();
    assert.deepEqual(errors, []);
    console.log('Cerera: single window, sandbox, registration, persistence, account isolation, sign-out and unsafe-link rejection passed.');
  } finally {
    if (app) await app.close();
    rmSync(profile, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
