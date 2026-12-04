const assert = require('node:assert/strict');
const { mkdtempSync, readFileSync, rmSync, mkdirSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright');

const root = path.resolve(__dirname, '..');
const profile = mkdtempSync(path.join(tmpdir(), 'cerera-custom-cards-'));
const password = 'Temporary custom cards test password';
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
let app;
async function openSystematisation(page) {
  await page.locator('.sidebar-nav').getByRole('button', { name: 'Systematisation', exact: true }).click();
  await page.getByRole('heading', { name: 'Systematisation', exact: true }).waitFor();
  const chooser = page.locator('.case-row').filter({ hasText: 'Custom cards case' });
  if (await chooser.count()) {
    await chooser.click();
  }
  await page.getByRole('button', { name: 'Create card type', exact: true }).first().waitFor();
}

(async () => {
  try {
    app = await _electron.launch({ executablePath: executablePath ?? require('electron'), args: packaged ? [] : [root], cwd: root, env: { ...process.env, CERERA_DATA_DIR: profile, POLYA_DATA_DIR: '' }, timeout: 30000 });
    const page = await app.firstWindow();
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.getByRole('button', { name: 'Create local account' }).click();
    await page.locator('[name=username]').fill('CustomCardsCheck');
    await page.locator('[name=password]').fill(password);
    await page.locator('[name=confirmation]').fill(password);
    await page.getByRole('button', { name: 'Create account', exact: true }).click();
    await page.getByRole('heading', { name: 'Investigations', exact: true }).waitFor();
    const caseId = await page.evaluate(async () => (await window.cerera.createCase({ title: 'Custom cards case' })).id);
    await page.reload();
    await page.getByRole('heading', { name: 'Investigations', exact: true }).waitFor();
    await openSystematisation(page);
    await page.getByRole('button', { name: 'Create card type', exact: true }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Card type name', { exact: true }).fill('Vehicle');
    await dialog.getByLabel('Card type description', { exact: true }).fill('Custom vehicle dossier');
    const sections = dialog.locator('.sys-builder-section');
    await sections.first().getByLabel('Section name', { exact: true }).fill('Settings');
    await sections.first().getByLabel('Field name', { exact: true }).fill('Full name');
    await sections.first().getByRole('button', { name: 'Add field', exact: true }).click();
    await sections.first().getByLabel('Field name', { exact: true }).nth(1).fill('Notes');
    await sections.first().getByLabel('Field type', { exact: true }).nth(1).selectOption('textarea');
    await dialog.getByRole('button', { name: 'Add section', exact: true }).click();
    await sections.nth(1).getByLabel('Section name', { exact: true }).fill('Owners');
    await sections.nth(1).getByLabel('Section layout', { exact: true }).selectOption('table');
    await sections.nth(1).getByLabel('Column name', { exact: true }).fill('Owner');
    await sections.nth(1).getByRole('button', { name: 'Add column', exact: true }).click();
    await sections.nth(1).getByLabel('Column name', { exact: true }).nth(1).fill('Source');
    await dialog.getByRole('button', { name: 'Save card type', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    console.log('Created custom card type with fields and table.');
    const card = page.locator('.sys-template-card').filter({ has: page.getByRole('heading', { name: 'Vehicle', exact: true }) });
    await card.locator('button.sys-template').click();
    await page.getByLabel('Report title', { exact: true }).fill('Vehicle report');
    await page.getByLabel('Full name', { exact: true }).fill('VIN-12345');
    await page.getByLabel('Notes', { exact: true }).fill('Многострочные\nданные');
    await page.getByRole('button', { name: 'Add row', exact: true }).click();
    await page.getByLabel('Owners, row 1, Owner', { exact: true }).fill('Иван');
    await page.getByLabel('Owners, row 1, Source', { exact: true }).fill('Реестр');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByRole('button', { name: 'All reports', exact: true }).click();
    console.log('Filled and saved custom report.');
    await page.getByRole('button', { name: 'Edit card type Vehicle', exact: true }).click();
    await dialog.getByLabel('Card type name', { exact: true }).fill('Vehicles updated');
    await dialog.getByRole('button', { name: 'Save card type', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    await page.locator('.sys-report-open').filter({ hasText: 'Vehicle report' }).click();
    assert.equal(await page.getByLabel('Full name', { exact: true }).inputValue(), 'VIN-12345');
    assert.equal(await page.locator('.sys-eyebrow').innerText(), 'VEHICLE');
    await page.getByRole('button', { name: 'Preview', exact: true }).click();
    const preview = page.frameLocator('iframe[title="Structured report preview"]');
    await preview.getByText('VIN-12345').first().waitFor();
    await preview.getByRole('heading', { name: 'Owners', exact: true }).waitFor();
    console.log('Existing report survived template edit and rendered its preview.');
    await page.getByRole('button', { name: 'Back to editing', exact: true }).click();
    await page.getByRole('button', { name: 'All reports', exact: true }).click();
    await page.getByRole('button', { name: 'Delete card type Vehicles updated', exact: true }).click();
    await dialog.getByRole('button', { name: 'Delete card type', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    await page.locator('.sys-report-open').filter({ hasText: 'Vehicle report' }).click();
    assert.equal(await page.getByLabel('Full name', { exact: true }).inputValue(), 'VIN-12345');
    await page.getByRole('button', { name: 'All reports', exact: true }).click();
    await page.getByRole('button', { name: 'Copy card type Personal dossier', exact: true }).click();
    assert.equal(await dialog.getByLabel('Card type name', { exact: true }).inputValue(), 'Personal dossier');
    await dialog.getByLabel('Card type name', { exact: true }).fill('My personal dossier');
    await dialog.getByRole('button', { name: 'Save card type', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    await page.reload();
    await page.getByRole('heading', { name: 'Investigations', exact: true }).waitFor();
    await openSystematisation(page);
    await page.getByRole('heading', { name: 'My personal dossier', exact: true }).waitFor();
    await page.getByRole('combobox', { name: 'Language / Язык' }).selectOption('ru');
    await page.getByRole('button', { name: 'Создать свой вид карточки', exact: true }).first().waitFor();
    await page.locator('.sys-report-open').filter({ hasText: 'Vehicle report' }).click();
    // User labels matching built-in UI words must not be translated.
    assert.equal(await page.getByLabel('Full name', { exact: true }).inputValue(), 'VIN-12345');
    await page.getByRole('button', { name: 'Все отчеты', exact: true }).click();
    const evidence = path.join(root, '../.verification');
    mkdirSync(evidence, { recursive: true });
    await page.screenshot({ path: path.join(evidence, 'systematisation-custom-types.png'), fullPage: true });
    assert.equal((await page.evaluate(id => window.cerera.listRecords(id, 'dossier'), caseId)).length, 1);
    assert.deepEqual(errors, []);
    assert.equal(app.windows().length, 1);
    console.log('Systematisation UI: custom types, fields, tables, report snapshots, preview, edit/delete, built-in copies, reload and Russian interface passed.');
  } finally {
    if (app) await app.close();
    rmSync(profile, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
