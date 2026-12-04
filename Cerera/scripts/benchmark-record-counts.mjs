import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { openVault, transaction } from '../desktop/database.mjs';
import { Investigations } from '../desktop/investigations.mjs';
import { Graphs } from '../desktop/graphs.mjs';
import { caseKinds, normalizeRecord } from '../desktop/workspace-records.mjs';

const directory = mkdtempSync(join(tmpdir(), 'cerera-counts-benchmark-'));
const db = openVault(join(directory, 'vault.sqlite'));
try {
  const cases = new Investigations(db, randomBytes(32), 'benchmark');
  const records = new Graphs(cases).records;
  const item = cases.create({ title: 'Synthetic performance fixture' });
  const now = new Date().toISOString();
  const body = normalizeRecord(item.id, 'report', {
    title: 'Long report', blocks: Array.from({ length: 4 }, (_, i) => ({ id: `block-${i}`, kind: 'markdown', text: 'Report evidence and context. '.repeat(900) })),
  });
  transaction(db, () => {
    for (let i = 0; i < 250; i++) records.insert({ ...body, id: `report-${i}`, caseId: item.id, kind: 'report', createdAt: now, updatedAt: now, deletedAt: i % 10 === 0 ? now : null, revision: 0 });
  });
  const previousCounts = () => {
    const entries = records.list(item.id).filter(entry => !entry.deletedAt);
    return Object.fromEntries(caseKinds.map(kind => [kind, entries.filter(entry => entry.kind === kind).length]));
  };
  assert.deepEqual(records.counts(item.id), previousCounts());
  function measure(work) {
    const samples = [];
    for (let i = 0; i < 12; i++) {
      const start = performance.now();
      work();
      samples.push(performance.now() - start);
    }
    return Number(samples.sort((a, b) => a - b)[Math.floor(samples.length / 2)].toFixed(2));
  }
  const before = measure(previousCounts);
  const after = measure(() => records.counts(item.id));
  const bytes = db.prepare('SELECT sum(length(payload)) AS bodies, sum(length(summary)) AS summaries FROM workspace_records').get();
  console.log(JSON.stringify({ fixture: '250 reports, four long text blocks each, 25 in Trash', iterations: 12, medianMs: { fullDocuments: before, encryptedSummaries: after }, speedup: Number((before / after).toFixed(1)), encryptedBytes: bytes }, null, 2));
} finally {
  db.close();
  rmSync(directory, { recursive: true, force: true });
}
