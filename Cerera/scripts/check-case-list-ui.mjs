import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright';
import executablePath from 'electron';
import { translate } from '../desktop/localization.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const profile = mkdtempSync(join(tmpdir(), 'cerera-case-list-ui-'));
const output = join(root, '..', '.verification');
mkdirSync(output, { recursive: true });
const env = { ...process.env, CERERA_DATA_DIR: profile };
delete env.ELECTRON_RUN_AS_NODE;
const t = (source, ...values) => translate(source, 'ru', ...values);
let app;
try {
  const packagedExecutable = process.argv[2];
  app = await electron.launch({ executablePath: packagedExecutable || executablePath, args: packagedExecutable ? [] : [root], cwd: root, env });
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.getByLabel('Language / Язык').selectOption('ru');
  await page.getByRole('button', { name: t('Create local account'), exact: true }).click();
  await page.locator('input[name=username]').fill('CaseListUITest');
  await page.locator('input[name=password]').fill('Case list test password');
  await page.locator('input[name=confirmation]').fill('Case list test password');
  await page.getByRole('button', { name: t('Create account'), exact: true }).click();
  await page.locator('.case-map').waitFor();

  const nav = page.locator('.sidebar');
  async function setView(view) {
    await nav.getByRole('button', { name: t('Settings'), exact: true }).click();
    const group = page.getByRole('group', { name: t('Case menu'), exact: true });
    const button = group.getByRole('button', { name: t(view), exact: true });
    await button.click();
    await page.waitForFunction(async expected => (await window.cerera.resume()).preferences.caseView === expected, view === 'List' ? 'list' : 'bubbles');
    assert.equal(await button.getAttribute('aria-pressed'), 'true');
    await nav.getByRole('button', { name: t('Investigations'), exact: true }).click();
  }
  async function createCase(title, folder = '', favorite = false, subcase = false) {
    await page.locator('.page-intro').getByRole('button', { name: t(subcase ? 'Create subcase' : 'New investigation'), exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.locator('input[name=title]').fill(title);
    await dialog.locator('input[name=folder]').fill(folder);
    if (favorite) await dialog.locator('input[name=favorite]').check();
    await dialog.getByRole('button', { name: t(subcase ? 'Create subcase' : 'Create case'), exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
  }

  await setView('List');
  await page.getByText(t('No investigations yet'), { exact: true }).waitFor();
  await createCase('Проверка владельцев', 'Компании', true);
  await createCase('Движение средств', 'Финансы');
  await createCase('Открытые источники');
  const rows = page.locator('.case-directory-rows > li');
  assert.equal(await rows.count(), 3);
  assert.equal(await page.locator('.case-map').count(), 0);
  await page.getByLabel(t('Filter cases'), { exact: true }).fill('владельцев');
  assert.equal(await rows.count(), 1);
  await page.getByLabel(t('Filter cases'), { exact: true }).fill('несуществующий кейс');
  await page.getByText(t('No cases match your filters.'), { exact: true }).waitFor();
  await page.getByRole('button', { name: t('Clear filters'), exact: true }).click();
  await page.getByLabel(t('Map case folder'), { exact: true }).selectOption('Финансы');
  assert.equal(await rows.count(), 1);
  await page.getByRole('button', { name: t('Clear filters'), exact: true }).click();
  await page.getByRole('checkbox', { name: t('Favorites only'), exact: true }).check();
  assert.equal(await rows.count(), 1);
  await page.getByRole('button', { name: t('Clear filters'), exact: true }).click();
  await page.getByLabel(t('Sort cases'), { exact: true }).selectOption('name');
  assert.match(await rows.first().innerText(), /Движение средств/);

  await page.getByRole('button', { name: t('Case details: {0}', 'Движение средств'), exact: true }).click();
  await page.locator('.case-panel').getByRole('button', { name: t('Edit'), exact: true }).click();
  await page.getByRole('dialog').locator('select[name=status]').selectOption('completed');
  await page.getByRole('button', { name: t('Save changes'), exact: true }).click();
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: t('Close case details'), exact: true }).click();
  await page.getByLabel(t('Map case status'), { exact: true }).selectOption('completed');
  assert.equal(await rows.count(), 1);
  await page.getByRole('button', { name: t('Clear filters'), exact: true }).click();
  await page.screenshot({ path: join(output, 'case-list-light.png'), animations: 'disabled' });
  await page.getByRole('button', { name: t('Switch to dark theme'), exact: true }).click();
  await page.screenshot({ path: join(output, 'case-list-dark.png'), animations: 'disabled' });

  await rows.filter({ hasText: 'Проверка владельцев' }).locator('.case-directory-open').click();
  await page.getByRole('heading', { name: 'Проверка владельцев', level: 1, exact: true }).waitFor();
  await page.locator('.case-directory').waitFor();
  await createCase('Дочерний кейс', '', false, true);
  assert.equal(await rows.count(), 1);
  await nav.getByRole('button', { name: t('Investigations'), exact: true }).click();
  assert.equal(await rows.count(), 3);
  await setView('Bubbles');
  assert.equal(await page.locator('.map-node').count(), 3);
  await page.locator('.map-node').filter({ hasText: 'Открытые источники' }).dblclick();
  await page.getByRole('heading', { name: 'Открытые источники', level: 1, exact: true }).waitFor();
  await setView('List');
  await nav.getByRole('button', { name: t('Settings'), exact: true }).click();
  await page.getByRole('button', { name: t('Sign out'), exact: true }).click();
  await page.locator('input[name=username]').fill('CaseListUITest');
  await page.locator('input[name=password]').fill('Case list test password');
  await page.getByRole('button', { name: t('Sign in'), exact: true }).click();
  await page.locator('.case-directory').waitFor();
  assert.equal(await rows.count(), 3);
  assert.equal(await page.locator('.case-map').count(), 0);
  await page.getByLabel('Language / Язык').selectOption('en');
  await nav.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('group', { name: 'Case menu', exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log('Case list UI passed: empty state, creation, search, folders, favorites, sorting, editing, status, opening, subcases, themes, bubbles, persistence and languages.');
} finally {
  await app?.close();
  if (!profile.startsWith(join(tmpdir(), 'cerera-case-list-ui-'))) throw new Error('Unexpected temporary profile path');
  rmSync(profile, { recursive: true, force: true });
}
