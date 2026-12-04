import { cp, mkdir } from 'node:fs/promises';

await mkdir('dist/assets/pdf', { recursive: true });
await Promise.all(['cmaps', 'standard_fonts', 'wasm', 'iccs', 'LICENSE'].map((name) => cp(
  `node_modules/pdfjs-dist/${name}`, `dist/assets/pdf/${name}`, { recursive: true },
)));
