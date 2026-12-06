import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright';
import executablePath from 'electron';
import { translate } from '../desktop/localization.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const profile = mkdtempSync(join(tmpdir(), 'cerera-document-export-'));
const output = resolve(root, '../.verification/document-export');
mkdirSync(output, { recursive: true });
const env = { ...process.env, CERERA_DATA_DIR: profile };
delete env.ELECTRON_RUN_AS_NODE;
const t = (source, ...values) => translate(source, 'ru', ...values);
let app;
try {
  const packagedExecutable = process.argv[2];
  console.log('Launching document UI check.');
  app = await electron.launch({ executablePath: packagedExecutable || executablePath, args: packagedExecutable ? [] : [root], cwd: root, env, timeout: 30000 });
  const page = await app.firstWindow({ timeout: 30000 });
  console.log('Opened main window.');
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.getByLabel('Language / Язык').selectOption('ru');
  await page.getByRole('button', { name: t('Create local account'), exact: true }).click();
  await page.locator('[name=username]').fill('DocumentExportCheck');
  await page.locator('[name=password]').fill('Document export test password');
  await page.locator('[name=confirmation]').fill('Document export test password');
  await page.getByRole('button', { name: t('Create account'), exact: true }).click();
  await page.locator('.case-map').waitFor();
  console.log('Created isolated test account.');
  const caseId = await page.evaluate(async () => {
    const id = (await window.cerera.createCase({ title: 'Проверка документов' })).id;
    await window.cerera.saveRecord(id, 'dossier', null, { title: 'Досье компании', description: 'Сведения о компании', blocks: [
      { id: 'heading', kind: 'heading', text: 'Владельцы', level: 1 },
      { id: 'text', kind: 'markdown', text: '**Иван Иванов**\n\n| Имя | Доля |\n| --- | --- |\n| Иван Иванов | 60% |\n| Анна Петрова | 40% |\n\n- Данные реестра\n- Проверено по архиву' },
    ] });
    await window.cerera.saveRecord(id, 'hypothesis', null, { title: 'Общий владелец', description: 'Компании связаны через владельца.', fields: { status: 'Investigating', confidence: 'Medium', reasoning: 'Совпадает адрес регистрации', supporting: 'Один директор', next: 'Проверить выписку' } });
    return id;
  });
  await page.reload();
  const nav = page.locator('.sidebar-nav');
  await nav.getByRole('button', { name: t('Open recent investigation {0}', 'Проверка документов'), exact: true }).click();
  const editor = page.locator('.record-editor');
  let reportId;
  for (const [kind, title, section] of [['dossier', 'Досье компании', 'Dossiers'], ['hypothesis', 'Общий владелец', 'Hypotheses']]) {
    console.log(`Checking ${kind}.`);
    await nav.getByRole('button', { name: t(section), exact: true }).click();
    await page.locator(kind === 'dossier' ? '.record-card' : '.hypothesis-card').filter({ hasText: title }).click();
    await editor.getByRole('button', { name: t('Preview'), exact: true }).click();
    const previewTitle = kind === 'dossier' ? t('Print preview') : t('PDF preview');
    await page.frameLocator(`iframe[title="${previewTitle}"]`).getByText(title, { exact: true }).waitFor();
    await editor.getByRole('button', { name: t('Back to editing'), exact: true }).click();
    const path = join(output, `${kind}.pdf`);
    await app.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath }); }, path);
    await editor.getByRole('button', { name: t('Download PDF'), exact: true }).click();
    await page.getByText(t('Document exported.'), { exact: true }).waitFor();
    assert.equal(readFileSync(path).subarray(0, 5).toString(), '%PDF-');
    console.log(`Saved ${kind} PDF.`);
    if (kind === 'dossier') await editor.getByLabel(t('Block text'), { exact: true }).fill('**Свежие изменения**\n\n| Имя | Доля |\n| --- | --- |\n| Иван Иванов | 60% |\n\n- Данные реестра');
    await editor.getByRole('button', { name: t('Перенести в Report'), exact: true }).click();
    const dialog = page.getByRole('dialog');
    if (reportId) await dialog.getByLabel(t('Куда перенести'), { exact: true }).selectOption(reportId);
    await dialog.getByRole('button', { name: t('Перенести и открыть'), exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    await editor.locator('.tiptap').getByText(kind === 'dossier' ? 'Свежие изменения' : title, { exact: true }).waitFor();
    const reports = await page.evaluate(id => window.cerera.listRecords(id, 'report'), caseId);
    assert.equal(reports.length, 1);
    reportId = reports[0].id;
    if (kind === 'dossier') assert.ok(reports[0].flow.content.some(node => node.type === 'table'));
    else {
      assert.ok(reports[0].flow.content.some(node => node.type === 'pageBreak'));
      await editor.locator('.tiptap').getByText('Свежие изменения', { exact: true }).waitFor();
    }
  }
  await page.screenshot({ path: join(output, 'integrated-report.png'), fullPage: true });
  assert.deepEqual(errors, []);
  assert.equal(app.windows().length, 1);
  console.log('Document UI passed: dossier and hypothesis previews, PDF downloads, save before transfer, new report, append to existing report, editable table, single main window.');
} finally {
  if (app) {
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
    await app.close();
  }
  const resolvedProfile = resolve(profile);
  assert.ok(resolvedProfile.startsWith(resolve(tmpdir()) + sep) && resolvedProfile.includes('cerera-document-export-'));
  rmSync(resolvedProfile, { recursive: true, force: true });
}
