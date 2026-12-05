import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright';
import executablePath from 'electron';
import { translate } from '../desktop/localization.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const profile = mkdtempSync(join(tmpdir(), 'cerera-dossier-templates-'));
const env = { ...process.env, CERERA_DATA_DIR: profile };
delete env.ELECTRON_RUN_AS_NODE;
const t = (source, ...values) => translate(source, 'ru', ...values);
let app;
try {
  const packagedExecutable = process.argv[2];
  app = await electron.launch({ executablePath: packagedExecutable || executablePath, args: packagedExecutable ? [] : [root], cwd: root, env });
  const page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.getByLabel('Language / Язык').selectOption('ru');
  await page.getByRole('button', { name: t('Create local account'), exact: true }).click();
  await page.locator('[name=username]').fill('DossierTemplatesCheck');
  await page.locator('[name=password]').fill('Dossier templates test password');
  await page.locator('[name=confirmation]').fill('Dossier templates test password');
  await page.getByRole('button', { name: t('Create account'), exact: true }).click();
  await page.locator('.case-map').waitFor();
  const caseIds = await page.evaluate(async () => [
    (await window.cerera.createCase({ title: 'Первое расследование' })).id,
    (await window.cerera.createCase({ title: 'Второе расследование' })).id,
  ]);
  await page.reload();
  const nav = page.locator('.sidebar-nav');
  async function openDossiers(caseTitle) {
    await nav.getByRole('button', { name: t('Open recent investigation {0}', caseTitle), exact: true }).click();
    await page.getByRole('heading', { name: caseTitle, exact: true }).waitFor();
    await nav.getByRole('button', { name: t('Dossiers'), exact: true }).click();
    await page.getByRole('button', { name: t('Create template'), exact: true }).waitFor();
  }
  await openDossiers('Первое расследование');
  await page.getByRole('button', { name: t('Create template'), exact: true }).click();
  const editor = page.locator('.record-editor');
  await editor.getByRole('heading', { name: t('Create dossier template'), exact: true }).waitFor();
  assert.equal(await editor.getByLabel(t('Template for'), { exact: true }).count(), 0);
  await editor.getByLabel(t('Record title'), { exact: true }).fill('Мой профиль');
  await editor.getByLabel(t('Record description'), { exact: true }).fill('Структура проверки компании');
  await editor.getByLabel(t('Block text'), { exact: true }).fill('Заполните сведения о компании');
  await editor.getByLabel(t('Add document block'), { exact: true }).selectOption('heading');
  await editor.getByLabel(t('Heading text'), { exact: true }).fill('Владельцы');
  await editor.getByLabel(t('Add document block'), { exact: true }).selectOption('table');
  await editor.getByRole('button', { name: t('Save template'), exact: true }).click();
  await editor.getByRole('heading', { name: 'Мой профиль', exact: true }).waitFor();
  await editor.getByRole('button', { name: t('Back to records'), exact: true }).click();
  const card = page.getByRole('region', { name: t('My dossier templates'), exact: true }).locator('.dossier-template-card');
  await card.getByText('Мой профиль', { exact: true }).waitFor();
  assert.equal((await page.evaluate(id => window.cerera.listRecords(id, 'dossier'), caseIds[0])).length, 0);
  const template = await page.evaluate(async () => (await window.cerera.listRecords(null, 'template')).find(item => item.title === 'Мой профиль'));
  assert.equal(template.fields.target, 'dossier');
  assert.equal(template.blocks.length, 3);
  await card.getByRole('button', { name: t('Use template'), exact: true }).click();
  assert.equal(await editor.getByLabel(t('Record title'), { exact: true }).inputValue(), '');
  assert.equal(await editor.getByLabel(t('Record description'), { exact: true }).inputValue(), template.description);
  assert.equal(await editor.getByLabel(t('Heading text'), { exact: true }).inputValue(), 'Владельцы');
  await editor.getByLabel(t('Record title'), { exact: true }).fill('Компания Пример');
  await editor.getByLabel(t('Block text'), { exact: true }).first().fill('Сведения только для этого досье');
  await editor.locator('button[type=submit]').click();
  await editor.getByRole('heading', { name: 'Компания Пример', exact: true }).waitFor();
  await editor.getByRole('button', { name: t('Back to records'), exact: true }).click();
  const [dossier] = await page.evaluate(id => window.cerera.listRecords(id, 'dossier'), caseIds[0]);
  assert.equal(dossier.blocks[0].text, 'Сведения только для этого досье');
  assert.notEqual(dossier.blocks[0].id, template.blocks[0].id);
  await card.getByRole('button', { name: t('Edit template {0}', 'Мой профиль'), exact: true }).click();
  await editor.getByLabel(t('Heading text'), { exact: true }).fill('Собственники');
  await editor.getByRole('button', { name: t('Save changes'), exact: true }).click();
  await editor.getByRole('button', { name: t('Back to records'), exact: true }).click();
  assert.equal((await page.evaluate(async id => (await window.cerera.listRecords(id, 'dossier'))[0], caseIds[0])).blocks[1].text, 'Владельцы');
  await page.reload();
  await openDossiers('Второе расследование');
  await card.getByText('Мой профиль', { exact: true }).waitFor();
  const output = join(root, '../.verification');
  mkdirSync(output, { recursive: true });
  await page.screenshot({ path: join(output, 'dossier-templates.png'), fullPage: true });
  await card.getByRole('button', { name: t('Use template'), exact: true }).click();
  assert.equal(await editor.getByLabel(t('Heading text'), { exact: true }).inputValue(), 'Собственники');
  assert.equal(await editor.getByLabel(t('Block text'), { exact: true }).first().inputValue(), 'Заполните сведения о компании');
  // The existing template selector offers the same saved template.
  await editor.getByLabel(t('Apply template'), { exact: true }).selectOption(template.id);
  assert.equal(await editor.getByLabel(t('Heading text'), { exact: true }).inputValue(), 'Собственники');
  await editor.getByRole('button', { name: t('Back to records'), exact: true }).click();
  const builtIns = page.getByRole('region', { name: t('Dossier templates'), exact: true });
  const headings = ['Общие сведения', 'Сведения из реестров/гос. источники', 'Сведения о трудовой или коммерческой деятельности', 'Цифровые следы'];
  const titles = ['Informational dossier', 'Operational dossier', 'Intelligence dossier'];
  assert.equal(await builtIns.locator('.dossier-template-card').count(), 3);
  for (const [index, title] of titles.entries()) {
    const starter = builtIns.locator('.dossier-template-card').filter({ has: page.getByText(t(title), { exact: true }) });
    assert.deepEqual(await starter.locator('li').allTextContents(), headings);
    const description = await starter.locator('p').first().textContent();
    await starter.getByRole('button', { name: t('Use template'), exact: true }).click();
    assert.equal(await editor.getByLabel(t('Record title'), { exact: true }).inputValue(), '');
    assert.equal(await editor.getByLabel(t('Record description'), { exact: true }).inputValue(), description);
    assert.deepEqual(await editor.getByLabel(t('Heading text'), { exact: true }).evaluateAll(inputs => inputs.map(input => input.value)), headings);
    // The selector uses the same built-in definitions as the cards.
    await editor.getByLabel(t('Apply template'), { exact: true }).selectOption(['informational', 'operational', 'intelligence'][index]);
    assert.equal(await editor.getByLabel(t('Record description'), { exact: true }).inputValue(), description);
    await editor.getByLabel(t('Record title'), { exact: true }).fill(t(title));
    await editor.getByLabel(t('Block text'), { exact: true }).first().fill(`Сведения ${index + 1}`);
    await editor.locator('button[type=submit]').click();
    await editor.getByRole('heading', { name: t(title), exact: true }).waitFor();
    await editor.getByRole('button', { name: t('Back to records'), exact: true }).click();
  }
  await page.reload();
  await openDossiers('Второе расследование');
  const savedDossiers = await page.evaluate(id => window.cerera.listRecords(id, 'dossier'), caseIds[1]);
  assert.equal(savedDossiers.length, 3);
  const blockIds = savedDossiers.flatMap(item => item.blocks.map(block => block.id));
  assert.equal(new Set(blockIds).size, blockIds.length);
  for (const item of savedDossiers) {
    assert.deepEqual(item.blocks.filter(block => block.kind === 'heading').map(block => block.text), headings);
    assert.equal(item.blocks.length, 8);
  }
  assert.deepEqual(errors, []);
  assert.equal(app.windows().length, 1);
  console.log('Dossier templates UI passed: three built-in dossiers, descriptions, four sections, selector, saving/reload, independent copies and custom template compatibility.');
} finally {
  if (app) await app.close();
  const resolvedProfile = resolve(profile);
  assert.ok(resolvedProfile.startsWith(resolve(tmpdir()) + sep) && resolvedProfile.includes('cerera-dossier-templates-'));
  rmSync(resolvedProfile, { recursive: true, force: true });
}
