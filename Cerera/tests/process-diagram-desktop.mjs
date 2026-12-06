import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron } from 'playwright';
import executablePath from 'electron';
import { translate } from '../desktop/localization.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const profile = mkdtempSync(join(tmpdir(), 'cerera-process-diagram-'));
const output = join(root, '.verification', 'process-diagram');
mkdirSync(output, { recursive: true });
const env = { ...process.env, CERERA_DATA_DIR: profile, POLYA_DATA_DIR: '' };
delete env.ELECTRON_RUN_AS_NODE;
const t = (key, ...values) => translate(key, 'ru', ...values);
const steps = ['начало плана', 'вступление в контакт', 'получение информации', 'обсуждение дальнейших действий', 'получение обратной связи', 'фиксация результатов', 'анализ и систематизация данных', 'подготовка итогов', 'заключение плана'];
let app;
let page;
try {
  const packaged = process.argv[2];
  app = await _electron.launch({ executablePath: packaged || executablePath, args: packaged ? [] : [root], cwd: root, env });
  page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  await page.setViewportSize({ width: 1500, height: 950 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.getByLabel('Language / Язык').selectOption('ru');
  const ids = await page.evaluate(async () => {
    await window.cerera.register({ username: 'DiagramCheck', password: 'Diagram check password', confirmPassword: 'Diagram check password', theme: 'light', language: 'ru' });
    const investigation = await window.cerera.createCase({ title: 'Проверка схем', description: '' });
    const graph = await window.cerera.createGraph(investigation.id, 'Этапы работы');
    return { caseId: investigation.id, graphId: graph.id };
  });
  async function openBoard() {
    await page.getByRole('button', { name: t('Open recent investigation {0}', 'Проверка схем'), exact: true }).click();
    await page.locator('.sidebar-nav').getByRole('button', { name: t('Intelligence Graph'), exact: true }).click();
    await page.locator('.graph-editor').waitFor();
  }
  const readGraph = () => page.evaluate(({ caseId, graphId }) => window.cerera.getGraph(caseId, graphId), ids);
  async function waitSaved() {
    await page.locator('.graph-save-saved').waitFor();
  }
  await page.reload();
  await openBoard();
  console.log('Opened board.');
  await page.locator('.graph-document-actions').getByRole('button', { name: t('Create diagram'), exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(t('Diagram steps'), { exact: true }).fill(steps.join('\n'));
  assert.ok(await dialog.locator('.process-diagram-preview svg text').count() >= 9);
  for (const layout of ['vertical', 'horizontal', 'loop']) {
    await dialog.getByLabel(t('Diagram layout')).selectOption(layout);
    assert.equal(await dialog.locator('.process-diagram-preview svg > g > path').count(), 8);
  }
  await page.screenshot({ path: join(output, 'preview.png') });
  console.log('Preview layouts checked.');
  await dialog.getByRole('button', { name: t('Add to canvas'), exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await waitSaved();
  assert.equal(await page.locator('.react-flow__node').count(), 9);
  assert.equal(await page.locator('.react-flow__edge').count(), 8);
  assert.equal(await page.getByLabel(t('Grid pattern')).inputValue(), 'lines');
  const saved = await readGraph();
  console.log('Inserted and saved nine steps.');
  assert.equal(saved.snapshot.grid, 'lines');
  assert.equal(saved.snapshot.edges[0].sourceSide, 'top');
  assert.equal(saved.snapshot.edges[3].targetSide, 'top');
  assert.equal(saved.snapshot.edges.at(-1).targetSide, 'bottom');
  await page.getByRole('button', { name: t('Focus board'), exact: true }).click();
  await page.getByRole('button', { name: t('Fit to content'), exact: true }).click();
  await page.waitForFunction(() => {
    const pane = document.querySelector('.graph-pane').getBoundingClientRect();
    return [...document.querySelectorAll('.react-flow__node')].every(node => {
      const box = node.getBoundingClientRect();
      return box.left >= pane.left + 90 && box.right <= pane.right - 55 && box.top >= pane.top + 55 && box.bottom <= pane.bottom - 125;
    });
  });
  await page.locator('.graph-pane').screenshot({ path: join(output, 'canvas.png') });
  // Actual rendered captions must fit in their measured bounds without clipping.
  const clipped = await page.locator('.board-text-content').evaluateAll(elements => elements.filter(element => element.scrollHeight > element.clientHeight + 1 || element.scrollWidth > element.clientWidth + 1).map(element => element.textContent));
  assert.deepEqual(clipped, []);
  console.log('Canvas text fits.');
  await page.getByRole('button', { name: t('Undo'), exact: true }).click();
  assert.equal(await page.locator('.react-flow__node').count(), 0);
  await page.getByRole('button', { name: t('Redo'), exact: true }).click();
  assert.equal(await page.locator('.react-flow__node').count(), 9);
  await waitSaved();
  const first = page.locator('.react-flow__node').filter({ hasText: steps[0] });
  await first.dblclick();
  await page.locator('.board-text-input[contenteditable="true"]').fill('Обновлённое начало');
  await page.locator('.board-text-input[contenteditable="true"]').press('Control+Enter');
  await waitSaved();
  assert.ok((await readGraph()).snapshot.nodes.some(node => node.label === 'Обновлённое начало'));
  console.log('Undo, redo and inline editing checked.');
  const styledPath = page.locator('.react-flow__edge').nth(1).locator('.graph-edge-path');
  const edgeId = (await readGraph()).snapshot.edges[1].id;
  const clickPoint = await styledPath.evaluate(path => {
    const point = path.getPointAtLength(path.getTotalLength() / 2);
    const screen = new DOMPoint(point.x, point.y).matrixTransform(path.getScreenCTM());
    return { x: screen.x, y: screen.y };
  });
  await page.mouse.click(clickPoint.x, clickPoint.y);
  await page.getByLabel(t('Connection line width'), { exact: true }).selectOption('6');
  await page.getByLabel(t('Arrow direction'), { exact: true }).selectOption('none');
  await waitSaved();
  assert.equal(await styledPath.evaluate(path => getComputedStyle(path).strokeWidth), '6px');
  assert.equal(await styledPath.getAttribute('marker-start'), null);
  assert.equal(await styledPath.getAttribute('marker-end'), null);
  await page.screenshot({ path: join(output, 'connection-style.png') });
  await page.getByRole('button', { name: t('Undo'), exact: true }).click();
  assert.ok(await styledPath.getAttribute('marker-end'));
  await page.getByRole('button', { name: t('Undo'), exact: true }).click();
  assert.equal(await styledPath.evaluate(path => getComputedStyle(path).strokeWidth), '1.25px');
  await page.getByRole('button', { name: t('Redo'), exact: true }).click();
  await page.getByRole('button', { name: t('Redo'), exact: true }).click();
  await waitSaved();
  const styledEdge = (await readGraph()).snapshot.edges.find(edge => edge.id === edgeId);
  assert.equal(styledEdge.strokeWidth, 6);
  assert.equal(styledEdge.direction, 'none');
  console.log('Connection thickness, hidden arrowhead and undo/redo checked.');
  // Exports exercise all four anchor sides and the selected grid through the real IPC path.
  for (const format of ['svg', 'png']) {
    const filePath = join(output, `diagram.${format}`);
    await app.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath }); }, filePath);
    await page.getByLabel(t('Export graph'), { exact: true }).selectOption(format);
    await page.waitForFunction(() => !document.querySelector('select[aria-label="Экспорт графа"]')?.disabled);
    const data = readFileSync(filePath);
    if (format === 'png') assert.equal(data.subarray(1, 4).toString(), 'PNG');
    else {
      const svg = data.toString();
      assert.match(svg, /M20 0H0V20/);
      assert.doesNotMatch(svg, /NaN|Infinity/);
      assert.equal((svg.match(/marker-end=/g) || []).length, 7);
      const thickLine = svg.match(/<path[^>]*stroke-width="6"[^>]*>/)?.[0];
      assert.ok(thickLine);
      assert.doesNotMatch(thickLine, /marker-(?:start|end)=/);
    }
  }
  await page.getByLabel(t('Grid pattern')).selectOption('none');
  await waitSaved();
  assert.equal(await page.locator('.react-flow__background').count(), 0);
  await page.getByLabel(t('Grid pattern')).selectOption('lines');
  await waitSaved();
  await page.reload();
  await openBoard();
  assert.equal(await page.locator('.react-flow__node').count(), 9);
  assert.equal(await page.getByLabel(t('Grid pattern')).inputValue(), 'lines');
  assert.ok((await readGraph()).snapshot.nodes.some(node => node.label === 'Обновлённое начало'));
  const reopenedEdge = (await readGraph()).snapshot.edges.find(edge => edge.id === edgeId);
  assert.equal(reopenedEdge.strokeWidth, 6);
  assert.equal(reopenedEdge.direction, 'none');
  // A second insertion preserves all previous objects and positions it below them.
  const before = (await readGraph()).snapshot;
  await page.locator('.graph-document-actions').getByRole('button', { name: t('Create diagram'), exact: true }).click();
  await dialog.getByLabel(t('Diagram steps')).fill('Первый этап\nВторой этап');
  await dialog.getByRole('button', { name: t('Add to canvas'), exact: true }).click();
  await waitSaved();
  const after = (await readGraph()).snapshot;
  for (const node of before.nodes) assert.deepEqual(after.nodes.find(item => item.id === node.id), node);
  const bottom = Math.max(...before.nodes.map(node => node.position.y + node.height));
  assert.ok(after.nodes.filter(node => !before.nodes.some(old => old.id === node.id)).every(node => node.position.y >= bottom + 100));
  const newEdges = after.edges.filter(edge => !before.edges.some(old => old.id === edge.id));
  assert.ok(newEdges.every(edge => edge.strokeWidth === 6 && edge.direction === 'none' && edge.style === 'curved' && edge.label === ''));
  await page.getByRole('button', { name: t('Fit to content'), exact: true }).click();
  await page.waitForFunction(() => {
    const pane = document.querySelector('.graph-pane').getBoundingClientRect();
    return [...document.querySelectorAll('.react-flow__node')].every(node => {
      const box = node.getBoundingClientRect();
      return box.left >= pane.left + 90 && box.right <= pane.right - 55 && box.top >= pane.top + 55 && box.bottom <= pane.bottom - 125;
    });
  });
  async function editEdge(id) {
    const path = page.locator(`.react-flow__edge[data-id="${id}"] .graph-edge-path`);
    const point = await path.evaluate(path => {
      const middle = path.getPointAtLength(path.getTotalLength() / 2);
      const screen = new DOMPoint(middle.x, middle.y).matrixTransform(path.getScreenCTM());
      return { x: screen.x, y: screen.y };
    });
    await page.mouse.click(point.x, point.y);
    await page.getByLabel(t('Connection line width'), { exact: true }).waitFor();
  }
  await editEdge(edgeId);
  await page.getByLabel(t('Dashed'), { exact: true }).check();
  await page.getByLabel(t('Connection label'), { exact: true }).fill('Только эта связь');
  await waitSaved();
  const priorBulk = (await readGraph()).snapshot;
  await page.getByRole('button', { name: t('Apply style to all connections'), exact: true }).click();
  await waitSaved();
  const bulk = (await readGraph()).snapshot;
  for (const edge of bulk.edges) {
    const prior = priorBulk.edges.find(item => item.id === edge.id);
    assert.deepEqual(edge, { ...prior, style: 'curved', direction: 'none', dashed: true, strokeWidth: 6 });
  }
  await page.getByRole('button', { name: t('Undo'), exact: true }).click();
  await waitSaved();
  assert.deepEqual((await readGraph()).snapshot.edges, priorBulk.edges);
  await page.getByRole('button', { name: t('Redo'), exact: true }).click();
  await waitSaved();
  const expectedStyle = { style: 'curved', direction: 'none', dashed: true, strokeWidth: 6 };
  assert.deepEqual(await page.evaluate(async () => (await window.cerera.preferences({})).preferences.canvasConnectionStyle), expectedStyle);
  // A different graph receives the remembered appearance, including its preview.
  await page.getByRole('button', { name: t('New graph'), exact: true }).click();
  await dialog.getByLabel(t('Graph name')).fill('Настройки новых связей');
  await dialog.getByRole('button', { name: t('Create graph'), exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  const nextGraphId = await page.getByLabel(t('Choose graph')).inputValue();
  await page.locator('.graph-document-actions').getByRole('button', { name: t('Create diagram'), exact: true }).click();
  await dialog.getByLabel(t('Diagram steps')).fill('Этап один\nЭтап два\nЭтап три');
  assert.equal(await dialog.locator('.process-diagram-preview [marker-end]').count(), 0);
  assert.equal(await dialog.locator('.process-diagram-preview path[stroke-width="6"]').count(), 2);
  await dialog.getByRole('button', { name: t('Add to canvas'), exact: true }).click();
  await waitSaved();
  await app.close();
  app = await _electron.launch({ executablePath: packaged || executablePath, args: packaged ? [] : [root], cwd: root, env });
  page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  page.on('pageerror', error => errors.push(error.message));
  await page.getByRole('button', { name: t('Sign in'), exact: true }).waitFor();
  await page.evaluate(async () => window.cerera.signIn({ username: 'DiagramCheck', password: 'Diagram check password', remember: false }));
  await page.reload();
  await openBoard();
  await page.getByLabel(t('Choose graph')).selectOption(nextGraphId);
  await page.getByRole('button', { name: t('Fit to content'), exact: true }).click();
  await page.getByRole('button', { name: t('Connect nodes'), exact: true }).click();
  await page.locator('.react-flow__node').filter({ hasText: 'Этап один' }).click();
  await page.locator('.react-flow__node').filter({ hasText: 'Этап три' }).click();
  await waitSaved();
  const manual = await page.evaluate(async ({ caseId, graphId }) => (await window.cerera.getGraph(caseId, graphId)).snapshot.edges, { caseId: ids.caseId, graphId: nextGraphId });
  assert.equal(manual.length, 3);
  for (const edge of manual) for (const [key, value] of Object.entries(expectedStyle)) assert.equal(edge[key], value);
  assert.ok(manual.every(edge => edge.label === ''));
  console.log('Connection defaults work across graphs and app restart; manual arrows and new diagrams inherit appearance; bulk apply preserves anchors and supports undo.');
  assert.deepEqual(errors, []);
  console.log('Passed: preview, layout, unclipped text, four anchors, undo/redo, inline editing, SVG/PNG, grid, reopening and safe insertion.');
  console.log(`Screenshots and exports: ${output}`);
} catch (error) {
  if (page) {
    await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {});
    console.error((await page.locator('body').innerText()).slice(0, 6500));
  }
  throw error;
} finally {
  if (app) await app.close();
}
