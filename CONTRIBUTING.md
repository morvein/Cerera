# Developing Cerera

Cerera is one application: `Cerera/` contains the main window, and `ReportEditor/`
contains its report editor component (the Polya build). A normal launch must open
only the main window.

## Environment

Install Node.js 24.7+ and npm. Run all commands below from the repository root.
The initial dependency installation requires an internet connection.

```sh
npm ci --prefix ReportEditor
npm ci --prefix Cerera
npm run build --prefix ReportEditor
npm run dev --prefix Cerera
```

To open the report editor window separately, run `npm start --prefix ReportEditor`.
Commit dependency changes together with the corresponding `package-lock.json`.

## Checks

Run unit tests and build both components:

```sh
npm test --prefix Cerera
node --test ReportEditor/tests/store.test.mjs
npm run build --prefix ReportEditor
npm run build --prefix Cerera
```

Desktop scenarios require a graphical session:

```sh
node Cerera/tests/security-smoke.cjs
node Cerera/tests/systematisation-desktop.cjs
npm test --prefix ReportEditor
```

[GitHub Actions](.github/workflows/desktop.yml) configures checks and packaging
for five platform configurations. Check the corresponding CI run for build results.

## Packaging

Install dependencies in **both** components. Build on the target operating system
and architecture; the Linux/macOS packaging script enforces this requirement.

| System | Commands from the repository root | Output |
| --- | --- | --- |
| Windows x64 | `npm run package:installer --prefix Cerera` | Combined installer at `Cerera/release/Cerera-Setup-<version>-x64.exe`, including the report editor |
| Windows x64, portable | `npm run package:win --prefix Cerera` | Main window build at `Cerera/release/build-*/Cerera-win32-x64/`; `active-build.txt` identifies the active directory |
| Linux x64/ARM64 | `npm run package:linux --prefix Cerera`, then `npm run package:linux --prefix ReportEditor` | AppImage and tar.gz files in each component's `release/` directory |
| macOS Intel/Apple Silicon | `npm run package:mac --prefix Cerera`, then `npm run package:mac --prefix ReportEditor` | DMG and ZIP files in each component's `release/` directory |

DEB/RPM packaging requires the actual HTTPS project URL in `CERERA_PROJECT_URL`;
CI sets it automatically. macOS requires Xcode Command Line Tools. Linux requires
graphical desktop libraries and packaging tools.
See [platform support](Cerera/docs/platforms.md) for details.

After packaging, open the main window with `Запустить.vbs` on Windows,
`sh Запустить.sh` on Linux or `sh Запустить.command` on macOS.

## Structure and assets

| Directory | Purpose |
| --- | --- |
| `Cerera/` | Main window, cases, graphs, systematisation, storage and integrations |
| `ReportEditor/` | Analytical report editor, OSR library and PDF export |
| `assets/` | README banner and original SVG logo |
| `scripts/` | Shared packaging and icon generation |
| `.github/` | CI and publishing instructions |

The `assets/cerera-fragment.svg` logo is used for icons without changing its geometry.
After updating the original, regenerate the PNG, ICO and ICNS assets with:

```sh
Cerera/node_modules/.bin/electron scripts/generate-icons.cjs
```

For isolated test data, set `CERERA_DATA_DIR` and `POLYA_DATA_DIR` to absolute paths.
Do not include real investigation materials, profile databases, passwords or API keys
in changes.
