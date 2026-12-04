import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { BoardUpload } from '../graph/model';

GlobalWorkerOptions.workerSrc = new URL(workerUrl, location.href).href;

function encode(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => {
    if (blob) resolve(blob);
    else reject(new Error('Could not save a rendered PDF page.'));
  }, 'image/webp', .91));
}

export async function renderPdfPages(file: { name: string; data: Uint8Array }, limit: number, progress: (status: string) => void) {
  const resources = new URL('./assets/pdf/', location.href);
  const loading = getDocument({
    data: new Uint8Array(file.data), cMapUrl: new URL('cmaps/', resources).href,
    standardFontDataUrl: new URL('standard_fonts/', resources).href, wasmUrl: new URL('wasm/', resources).href, iccUrl: new URL('iccs/', resources).href,
    useWorkerFetch: false, enableXfa: false, maxImageSize: 40_000_000, canvasMaxAreaInBytes: 64_000_000,
  });
  const images: BoardUpload[] = [];
  let total = 0;
  try {
    const pdf = await loading.promise;
    if (pdf.numPages < 1 || pdf.numPages > limit) throw new Error(`This report has room for ${limit} more pages.`);
    const title = file.name.replace(/\.pdf$/i, '').slice(0, 180);
    for (let index = 1; index <= pdf.numPages; index += 1) {
      progress(`Rendering page ${index} of ${pdf.numPages}…`);
      const page = await pdf.getPage(index);
      const actual = page.getViewport({ scale: 1 });
      const scale = Math.min(1550 / actual.width, 2180 / actual.height, 4);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      try {
        await page.render({ canvas, viewport, background: '#ffffff' }).promise;
        const blob = await encode(canvas);
        total += blob.size;
        if (total > 32_000_000) throw new Error('The PDF pages are too large for a single import. Try a smaller PDF.');
        images.push({ name: `${title} – page ${index}.webp`, data: new Uint8Array(await blob.arrayBuffer()) });
      } finally {
        canvas.width = 0;
        canvas.height = 0;
        page.cleanup();
      }
    }
    return images;
  } catch (error) {
    if (error instanceof Error && error.name === 'PasswordException') throw new Error('Unlock this PDF before importing it.');
    throw error;
  } finally {
    await loading.destroy().catch(() => {});
  }
}
