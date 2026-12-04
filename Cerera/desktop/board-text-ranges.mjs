const validColor = (value, empty) => value === empty || (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value));
const boundary = (text, index) => !(index > 0 && index < text.length && /[\uD800-\uDBFF]/.test(text[index - 1]) && /[\uDC00-\uDFFF]/.test(text[index]));

export function normalizeTextRanges(input, label) {
  if (!Array.isArray(input) || input.length > 12000) throw new Error('Invalid text color ranges.');
  const ranges = input.map(range => {
    if (!Number.isInteger(range?.from) || !Number.isInteger(range?.to) || range.from < 0 || range.to <= range.from || range.to > label.length
      || !boundary(label, range.from) || !boundary(label, range.to)
      || (range.color !== undefined && !validColor(range.color, 'auto'))
      || (range.highlight !== undefined && !validColor(range.highlight, 'none'))) throw new Error('Invalid text color ranges.');
    return { from: range.from, to: range.to, ...(range.color !== undefined ? { color: range.color } : {}), ...(range.highlight !== undefined ? { highlight: range.highlight } : {}) };
  }).sort((a, b) => a.from - b.from);
  const result = [];
  let end = 0;
  for (const range of ranges) {
    if (range.from < end) throw new Error('Text color ranges must not overlap.');
    end = range.to;
    if (range.color === undefined && range.highlight === undefined) continue;
    const last = result.at(-1);
    if (last?.to === range.from && last.color === range.color && last.highlight === range.highlight) last.to = range.to;
    else result.push(range);
  }
  return result;
}

export function textRuns(label, ranges = []) {
  const runs = [];
  let offset = 0;
  for (const range of ranges) {
    if (range.from > offset) runs.push({ from: offset, to: range.from, text: label.slice(offset, range.from) });
    runs.push({ ...range, text: label.slice(range.from, range.to) });
    offset = range.to;
  }
  if (offset < label.length) runs.push({ from: offset, to: label.length, text: label.slice(offset) });
  return runs;
}

export function rebaseTextRanges(before, after, ranges = []) {
  if (before === after) return ranges;
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  while (!boundary(before, start) || !boundary(after, start)) start--;
  let oldEnd = before.length, newEnd = after.length;
  while (oldEnd > start && newEnd > start && before[oldEnd - 1] === after[newEnd - 1]) { oldEnd--; newEnd--; }
  while (!boundary(before, oldEnd) || !boundary(after, newEnd)) { oldEnd++; newEnd++; }
  const delta = newEnd - oldEnd;
  const result = ranges.flatMap(range => {
    const pieces = [];
    const leftEnd = Math.min(start, range.to);
    if (range.from < leftEnd) pieces.push({ ...range, to: leftEnd });
    const rightStart = Math.max(oldEnd, range.from);
    if (rightStart < range.to) pieces.push({ ...range, from: rightStart + delta, to: range.to + delta });
    return pieces;
  });
  return normalizeTextRanges(result, after);
}
