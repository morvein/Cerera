const assert = require('node:assert/strict');
const { mkdtempSync, readFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright');

const root = path.resolve(__dirname, '..');
const profile = mkdtempSync(path.join(tmpdir(), 'cerera-appearance-'));
const executablePath = process.argv.includes('--packaged')
  ? path.join(root, 'release', readFileSync(path.join(root, 'release/active-build.txt'), 'utf8').trim(), 'Cerera-win32-x64/Cerera.exe')
  : require('electron');
let app;
const errors = [];
async function launch() {
  app = await _electron.launch({ executablePath, args: process.argv.includes('--packaged') ? [] : [root], cwd: root,
    env: { ...process.env, CERERA_DATA_DIR: profile, POLYA_DATA_DIR: '' }, timeout: 30000 });
  const page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  page.on('pageerror', error => errors.push(error.message));
  return page;
}
async function openBoard(page) {
  await page.getByRole('button', { name: 'Open recent investigation Canvas settings check', exact: true }).click();
  await page.locator('.sidebar-nav').getByRole('button', { name: 'Intelligence Graph', exact: true }).click();
  await page.locator('.graph-editor').waitFor();
}
async function addText(page, text, x = 180) {
  await page.getByRole('button', { name: 'Place text', exact: true }).click();
  await page.locator('.react-flow__pane').click({ position: { x, y: 120 }, force: true });
  await page.locator('.board-text-input[contenteditable="true"]').fill(text);
}
async function checkStyle(page) {
  assert.equal(await page.getByLabel('Text font', { exact: true }).inputValue(), 'Georgia');
  assert.equal(await page.getByLabel('Text font size', { exact: true }).inputValue(), '32');
  assert.equal(await page.getByLabel('Text alignment', { exact: true }).inputValue(), 'center');
  assert.equal(await page.getByRole('button', { name: 'Bold text', exact: true }).getAttribute('aria-pressed'), 'true');
}

(async () => {
  try {
    let page = await launch();
    await page.getByRole('button', { name: 'Create local account' }).waitFor();
    for (const colorScheme of ['dark', 'light']) {
      await page.emulateMedia({ colorScheme });
      await page.waitForFunction(expected => document.documentElement.dataset.theme === expected, colorScheme);
    }
    const ids = await page.evaluate(async () => {
      await window.cerera.register({ username: 'AppearanceCheck', password: 'Appearance check password', confirmPassword: 'Appearance check password', theme: 'system' });
      const item = await window.cerera.createCase({ title: 'Canvas settings check', description: '' });
      const graph = await window.cerera.createGraph(item.id, 'First canvas');
      return { caseId: item.id, graphId: graph.id };
    });
    await page.reload();
    await page.getByRole('heading', { name: 'Investigations', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    assert.equal(await page.getByRole('button', { name: 'Follow system', exact: true }).getAttribute('aria-pressed'), 'true');
    await page.getByRole('button', { name: 'Dark', exact: true }).click();
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    await page.emulateMedia({ colorScheme: 'light' });
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
    await page.getByRole('button', { name: 'Follow system', exact: true }).click();
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
    assert.equal(await app.evaluate(({ nativeTheme }) => nativeTheme.themeSource), 'system');
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    console.log('System theme tracks light/dark changes; manual choice and returning to OS mode work.');

    await openBoard(page);
    await addText(page, 'Original');
    await page.getByLabel('Text font', { exact: true }).selectOption('Georgia');
    await page.getByLabel('Text font size', { exact: true }).fill('32');
    await page.getByLabel('Text font size', { exact: true }).press('Enter');
    await page.getByLabel('Text alignment', { exact: true }).selectOption('center');
    await page.getByRole('button', { name: 'Bold text', exact: true }).click();
    await addText(page, 'Same canvas', 450);
    await checkStyle(page);
    await page.getByRole('button', { name: 'New graph', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.locator('input').fill('Second canvas');
    await dialog.getByRole('button', { name: 'Create graph', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    await addText(page, 'Next canvas');
    await checkStyle(page);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const original = await page.evaluate(async ({ caseId, graphId }) => (await window.cerera.getGraph(caseId, graphId)).snapshot.nodes.find(node => node.label === 'Original'), ids);
    assert.equal(original.textStyle.fontSize, 32);
    await app.close();
    app = null;
    page = await launch();
    await page.getByRole('button', { name: 'Sign in', exact: true }).waitFor();
    await page.evaluate(async () => window.cerera.signIn({ username: 'AppearanceCheck', password: 'Appearance check password', remember: false }));
    await page.reload();
    await page.getByRole('heading', { name: 'Investigations', exact: true }).waitFor();
    await openBoard(page);
    await addText(page, 'After restart', 680);
    await checkStyle(page);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    assert.deepEqual(errors, []);
    console.log('Font, size, alignment and bold persist across objects, canvases and app restart.');
  } finally {
    if (app) await app.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
