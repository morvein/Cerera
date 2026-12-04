# Cerera report editor (Polya)

The interface supports **English** and **Russian**. The language switch is on the right of the top toolbar. The choice is saved in the editor settings and applies immediately; entered text, report names and custom styles are not translated. A normal Cerera launch does not open a separate editor window automatically.

Polya is Cerera's component for editing analytical and OSINT reports.
Builds are configured for Windows, Linux x64/ARM64 and macOS 13+ on Intel/Apple Silicon.
See [Cerera platform support](../Cerera/docs/platforms.md) for requirements,
commands and verification status. The editor stores reports in SQLite, opens
portable `.osr` files and prints PDF using the document's calculated layout.
It requires no registration, cloud storage or network services.

## Launching

1. Once a release is published, install the combined `Cerera-Setup-<version>-x64.exe` package from GitHub Releases. The report editor component is available in the Cerera Start menu folder. The installer is unsigned.
2. From the source project, double-click `Polya.cmd` in `ReportEditor`. It opens the packaged copy in `release\win-unpacked` or the local Electron runtime with the built interface.
3. Reports and settings are saved in the application's `%APPDATA%` directory. To use a separate library, set `POLYA_DATA_DIR` to an absolute path. `reports.sqlite` uses SQLite WAL to recover committed records. Autosave runs approximately 620 ms after typing stops.

## Reports and PDF

- **New report** creates an empty document or uses a selected structure. Set the project folder when creating the report or in its properties. Search, heading structure and thumbnails are available on the left.
- **Page settings** controls paper, orientation, margins, headers, footers and footnotes. Choose the scope: document, section, current page, selected pages or all pages except the first. To apply a background to all existing and future pages, select **Entire document** before uploading it.
- **Insert** and `/` add images, footnotes, tables, quotes, figure references, a table of contents, a source list and analytical blocks. Original images are stored locally by SHA-256. Block properties include PNG export for sharing an image without its original metadata.
- **Block** opens the selected element's size and formatting settings, including **Keep together** and **Keep with next**. For a section with its own paper settings, insert **New section** and select the appropriate scope.
- To align a paragraph or heading, hover over the block and drag its left handle. A horizontal dashed guide shows the insertion point; a vertical guide appears beside the left margin or another text block's edge. Single-line text can also snap to the page center. Releasing applies the indent and hides the guides.
- **Sources** stores user-entered information and local screenshots. Entries can be linked to a footnote, quote or evidence item.
- **Export PDF** prints the whole document, current page, selected thumbnails or a range such as `2–5, 8, 12–15`. By default, the format matches the preview. If you choose another format, the editor recalculates pages for output and restores the original format afterward.
- **File → Save as OSR** includes the document model, settings and used attachments. Opening a file adds a copy to the local library. Portable files and the local library do not use application-level encryption.

### Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+N`, `Ctrl+O` | New report, open `.osr` |
| `Ctrl+S`, `Ctrl+Shift+S` | Save to library, save `.osr` |
| `Ctrl+Z`, `Ctrl+Y` | Undo, redo |
| `Ctrl+B`, `Ctrl+I`, `Ctrl+U` | Bold, italic, underline |
| `Ctrl+K` | Add or edit a hyperlink |
| `Ctrl+F`, `Ctrl+H` | Find, replace |
| `Ctrl+P`, `Ctrl+Enter` | Export PDF, insert a page break |
| `/` at the start of a paragraph | Find an insert command by name |

## Building from source

You need Node.js 24.7+ and npm. The initial dependency installation and NSIS setup require an internet connection. In PowerShell, open `ReportEditor` and run:

```powershell
npm ci
npm run dev
npm test
npm run package:win -- --config.electronDist=node_modules/electron/dist
```

`npm run check` checks TypeScript and Svelte. `npm test` runs unit tests and a desktop scenario in an isolated `.verify` profile. Electron's nested AppContainer may require running tests from a regular PowerShell session if the development environment's filesystem sandbox restricts binary access. The scripts keep Electron's sandbox enabled.

After packaging, check the built application separately with `node tests/packaged-smoke.mjs`. Recorded check results are available in the [verification report](docs/verification.md).

## Architecture

| File | Purpose |
| --- | --- |
| `src/model.ts` | Versioned report model, styles, templates and paper sizes |
| `src/editor.ts` | Unified Tiptap document, analytical blocks and paste handling |
| `src/pagination.ts` | DOM measurement, page breaks, page widgets and footnote placement |
| `src/render.ts` | Shared page elements, thumbnails, preflight checks and PDF preparation |
| `desktop/store.mjs` | SQLite, attachment deduplication, portable OSR and atomic writes |
| `desktop/main.mjs` | Window, system dialogs and PDF printing through Chromium |

The component uses Svelte, TypeScript, Tiptap, SQLite and Electron. Chromium measures text in the window and prints it with the same fonts and geometry. Rust was unavailable on the development machine. Inter and Source Serif 4 are bundled under the SIL OFL. Other font families come from Windows or imported TTF/OTF files.

## Release limitations

- If an indivisible cell or block is too tall, the editor displays it on an enlarged page and identifies the affected page during preflight. Resize the block or change the paper format before exporting.
- Images can be inline or separate blocks. Contour text wrapping and gradient backgrounds are not implemented. GIFs become static images in PDF.
- PDF uses fonts available on the machine. Imported TTF/OTF files are checked for embedding permissions. Spellchecking depends on local Windows dictionaries.
- Undo/Redo applies to Tiptap operations, including text, blocks, breaks and section settings. Report settings and source registry entries are saved as separate operations.
- Attachments are limited to 32 MB each; portable OSR files to 512 MB. Builds and tests were performed on Windows 11 x64. A separate Windows 10 launch has not been verified.

## License

Part of Cerera, licensed under the [MIT License](../LICENSE). Bundled font licenses are in `public/licenses/`; third-party dependencies retain their respective licenses.
