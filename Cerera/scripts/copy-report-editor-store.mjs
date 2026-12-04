import { copyFile } from 'node:fs/promises';

await copyFile(new URL('../../ReportEditor/desktop/store.mjs', import.meta.url), new URL('../desktop/report-editor-store.mjs', import.meta.url));
