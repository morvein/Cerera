import { maxBoardFileSize } from './board-assets.mjs';
import { InputError } from './investigations.mjs';

export const boardClipboardType = 'web application/x-cerera-board-selection';

export async function readBoardClipboard(clipboard) {
  const items = await clipboard.read();
  for (const item of items) {
    if (!item.types.includes(boardClipboardType)) continue;
    const blob = await item.getType(boardClipboardType);
    if (blob.size > 64) throw new InputError('Invalid board clipboard selection.');
    const token = await blob.text();
    if (!/^[0-9a-f-]{36}$/i.test(token)) throw new InputError('Invalid board clipboard selection.');
    return { kind: 'selection', token };
  }
  for (const item of items) {
    if (!item.types.includes('image/png')) continue;
    const blob = await item.getType('image/png');
    if (blob.size > maxBoardFileSize) throw new InputError('This clipboard image exceeds 25 MB.');
    const data = Buffer.from(await blob.arrayBuffer());
    if (data.length < 24 || data.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw new InputError('Could not read the clipboard image.');
    const width = data.readUInt32BE(16), height = data.readUInt32BE(20);
    if (!width || !height || width * height > 50_000_000) throw new InputError('This clipboard image is too large.');
    return { kind: 'image', data };
  }
  const text = await clipboard.readText();
  if (text.length > 4000) throw new InputError('Attach longer text as a file or paste it in smaller sections.');
  return { kind: 'text', text };
}
