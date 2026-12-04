import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeTextRanges, textRuns, rebaseTextRanges } from '../desktop/board-text-ranges.mjs';

test('text colors preserve unselected gaps and merge only equal adjacent fragments', () => {
  const label = 'Before COLOR after';
  const ranges = normalizeTextRanges([{ from: 7, to: 9, highlight: '#fff2a8' }, { from: 9, to: 12, highlight: '#fff2a8' }, { from: 13, to: 18, color: '#5286ff' }], label);
  assert.deepEqual(ranges, [{ from: 7, to: 12, highlight: '#fff2a8' }, { from: 13, to: 18, color: '#5286ff' }]);
  assert.deepEqual(textRuns(label, ranges).map(run => [run.text, run.color, run.highlight]), [
    ['Before ', undefined, undefined], ['COLOR', undefined, '#fff2a8'], [' ', undefined, undefined], ['after', '#5286ff', undefined],
  ]);
});

test('a cleared selection can override a legacy whole-block highlight without changing neighbours', () => {
  const ranges = normalizeTextRanges([{ from: 2, to: 4, color: 'auto', highlight: 'none' }], 'abcdef');
  assert.deepEqual(textRuns('abcdef', ranges), [{ from: 0, to: 2, text: 'ab' }, { from: 2, to: 4, color: 'auto', highlight: 'none', text: 'cd' }, { from: 4, to: 6, text: 'ef' }]);
});

test('range validation rejects overlaps, invalid styles, out-of-bounds positions and split emoji', () => {
  for (const ranges of [[{ from: 1, to: 4 }, { from: 3, to: 5 }], [{ from: -1, to: 3 }], [{ from: 0, to: 7 }], [{ from: 1.5, to: 3 }], [{ from: 0, to: 1, color: 'url(file:///secret)' }]]) {
    assert.throws(() => normalizeTextRanges(ranges, 'abcdef'));
  }
  assert.throws(() => normalizeTextRanges([{ from: 1, to: 2, color: '#ffffff' }], '🙂abc'));
  assert.deepEqual(normalizeTextRanges([{ from: 0, to: 2, color: '#ffffff' }], '🙂abc'), [{ from: 0, to: 2, color: '#ffffff' }]);
});

test('plain text property edits preserve unchanged colored text and Unicode boundaries', () => {
  const ranges = [{ from: 7, to: 12, highlight: '#fff2a8' }];
  assert.deepEqual(rebaseTextRanges('Before COLOR after', '🙂 Before COLOR after', ranges), [{ from: 10, to: 15, highlight: '#fff2a8' }]);
  assert.deepEqual(rebaseTextRanges('Before COLOR after', 'Before after', ranges), []);
  assert.deepEqual(rebaseTextRanges('🙂 COLOR', '😀 COLOR', [{ from: 0, to: 2, color: '#5286ff' }, { from: 3, to: 8, highlight: '#fff2a8' }]), [{ from: 3, to: 8, highlight: '#fff2a8' }]);
});
