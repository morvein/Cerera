import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright';
import executablePath from 'electron';
import { translate } from '../desktop/localization.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const profile = mkdtempSync(join(tmpdir(), 'cerera-subcases-ui-'));
const output = join(root, '..', '.verification');
mkdirSync(output, { recursive: true });
const env = { ...process.env, CERERA_DATA_DIR: profile };
delete env.ELECTRON_RUN_AS_NODE;
let app;
const t = (text, ...values) => translate(text, 'ru', ...values);
try {
  app = await electron.launch({ executablePath, args: [root], cwd: root, env });
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.getByLabel('Language / Язык').selectOption('ru');
  await page.getByRole('button', { name: t('Create local account'), exact: true }).click();
  await page.locator('input[name=username]').fill('SubcaseUITest');
  await page.locator('input[name=password]').fill('Subcase test password');
  await page.locator('input[name=confirmation]').fill('Subcase test password');
  await page.getByRole('button', { name: t('Create account'), exact: true }).click();
  await page.getByRole('heading', { name: t('Investigations'), exact: true }).waitFor();

  async function createCase(title, subcase = false) {
    await page.locator('.page-intro').getByRole('button', { name: t(subcase ? 'Create subcase' : 'New investigation'), exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.locator('input[name=title]').fill(title);
    await dialog.getByRole('button', { name: t(subcase ? 'Create subcase' : 'Create case'), exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    await page.locator('.map-node').filter({ hasText: title }).waitFor();
  }
  async function openBubble(title) {
    await page.locator('.map-node').filter({ hasText: title }).dblclick();
    await page.getByRole('heading', { name: title, exact: true, level: 1 }).waitFor();
  }

  await createCase('Тестовый кейс');
  await openBubble('Тестовый кейс');
  await createCase('Владельцы', true);
  await createCase('Платежи', true);
  await createCase('Связи', true);
  assert.equal(await page.locator('.map-node').count(), 3);
  await page.locator('.case-map-controls summary').filter({ hasText: t('Forces') }).click();
  await page.getByRole('checkbox', { name: t('Enable physics'), exact: true }).uncheck();
  await page.locator('.case-map-controls summary').filter({ hasText: t('Forces') }).click();
  const node = page.locator('.map-node').filter({ hasText: 'Владельцы' });
  const before = await page.evaluate(async () => (await window.cerera.listCases()).find(item => item.title === 'Владельцы'));
  await node.focus();
  await node.press('ArrowRight');
  await page.waitForFunction(async oldX => (await window.cerera.listCases()).find(item => item.title === 'Владельцы').x > oldX, before.x);
  await openBubble('Владельцы');
  await createCase('Директор', true);
  await page.getByRole('button', { name: t('Back to case: {0}', 'Тестовый кейс'), exact: true }).click();
  await page.getByRole('heading', { name: 'Тестовый кейс', exact: true, level: 1 }).waitFor();
  assert.equal(await page.locator('.map-node').count(), 3);
  const after = await page.evaluate(async () => (await window.cerera.listCases()).find(item => item.title === 'Владельцы'));
  assert.equal(after.x, before.x + 2);
  await page.screenshot({ path: join(output, 'subcases-light.png') });
  await page.getByRole('button', { name: t('Switch to dark theme'), exact: true }).click();
  await page.screenshot({ path: join(output, 'subcases-dark.png') });
  await page.getByRole('button', { name: t('All investigations'), exact: true }).click();
  await page.getByRole('heading', { name: t('Investigations'), exact: true }).waitFor();
  assert.equal(await page.locator('.map-node').count(), 1);
  await openBubble('Тестовый кейс');
  assert.equal(await page.locator('.map-node').count(), 3);
  assert.deepEqual(errors, []);
  console.log('Subcase UI passed: create, nested creation, bubbles, movement, parent navigation, themes and root isolation.');
  console.log(`Screenshots: ${output}`);
} finally {
  await app?.close();
  // This directory is owned by this smoke check and never points to a real profile.
  if (!profile.startsWith(join(tmpdir(), 'cerera-subcases-ui-'))) throw new Error('Unexpected temporary profile path');
  rmSync(profile, { recursive: true, force: true });
}
