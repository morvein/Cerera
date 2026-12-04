import { api } from '../api';
import type { BoardFile, BoardFileData, BoardUpload, GraphNode } from './model';

const maxFileSize = 25 * 1024 * 1024;
const maxBatchSize = 60 * 1024 * 1024;

export function parseBoardLink(input: string) {
  const value = input.trim();
  if (!value || value.length > 2048) return null;
  try {
    const url = new URL(/^www\./i.test(value) ? `https://${value}` : value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password && url.href.length <= 2048 ? url : null;
  } catch { return null; }
}

export function fileDescription(file: BoardFile) {
  const type = file.mime === 'application/pdf' ? 'PDF' : file.name.split('.').length > 1 ? file.name.split('.').at(-1)!.toUpperCase().slice(0, 10) : 'File';
  const size = file.size >= 1024 * 1024 ? `${(file.size / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(file.size / 1024))} KB`;
  return `${type} · ${size}`;
}

export async function uploads(files: File[]): Promise<BoardUpload[]> {
  if (files.length > 8) throw new Error('Choose up to 8 files at a time.');
  if (files.some((file) => !file.size || file.size > maxFileSize)) throw new Error('Choose non-empty files of 25 MB or less.');
  if (files.reduce((sum, file) => sum + file.size, 0) > maxBatchSize) throw new Error('Choose a batch of files totaling 60 MB or less.');
  return Promise.all(files.map(async (file) => ({ name: file.name, data: new Uint8Array(await file.arrayBuffer()) })));
}

export function imageBlob(file: BoardFileData) {
  return new Blob([Uint8Array.from(file.data)], { type: file.mime });
}

export async function exportImages(caseId: string, nodes: GraphNode[]) {
  const images = new Map<string, string>();
  let total = 0;
  for (const node of nodes) {
    if (node.kind !== 'image' || !node.assetId || images.has(node.assetId)) continue;
    const file = await api.getBoardFile(caseId, node.assetId);
    total += file.size;
    if (total > maxFileSize) throw new Error('This board has too much image data for image export. Export the board as JSON to keep all attachments.');
    const uri = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Could not read the image.'));
      reader.onerror = () => reject(new Error('Could not read the image.'));
      reader.readAsDataURL(imageBlob(file));
    });
    images.set(node.assetId, uri);
  }
  return images;
}
