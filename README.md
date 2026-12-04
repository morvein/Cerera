<p align="center">
  <img src="assets/cererabanner.png" alt="Cerera — reports, systematisation, dossiers, visualization, hypotheses, tool catalog and AI assistant" width="100%">
</p>

# Cerera

**Turn scattered information into a connected investigation.**

Cerera is a desktop workspace for research, OSINT and analysis. Organize materials
into cases, map connections, test hypotheses and prepare reports in one application.
Core features run locally and work offline. The AI assistant requires an internet
connection and your own Gemini API key.

Interface: **English / Russian** · Build platforms: **Windows / Linux / macOS**

[Download and install](#download-and-install) ·
[Run from source](#run-from-source) ·
[Documentation](#documentation)

## Features

| Tool | What it does |
| --- | --- |
| Cases and subcases | Organize investigations, materials and nested lines of inquiry |
| Systematisation | Structure people, organizations, events and sources using built-in or custom card types |
| Dossiers | Compile information, links and files into documents with reusable templates |
| Visualization | Build connection graphs and boards with text, images and attachments; export PNG and SVG |
| Hypotheses | Track reasoning, status, supporting evidence and contradicting evidence |
| Reports | Edit text, tables and illustrations; lay out pages and export PDF |
| Tool catalog | Maintain your own collection of tool descriptions, links and commands |
| Gemini AI assistant | Analyze saved materials and make changes at your request |

The report editor in `ReportEditor/` is part of Cerera; its internal build name is
Polya. A normal launch opens the main Cerera window. Open the editor when needed.

## Download and install

On the repository page, open **Releases**, choose a release and expand **Assets**.
Download the package for your operating system and architecture. **Source code (zip)**
contains source files and requires the [development setup](#run-from-source).
Packaged builds do not require Node.js or npm.

If no releases have been published yet, run from source. The configured GitHub Actions
workflow builds packages and saves them under **Actions → Cerera desktop builds →
a successful run → Artifacts**. It does not publish Releases automatically.
Downloading Artifacts requires a GitHub account. Extract the artifact archive first.

### Windows

Project requirements: **Windows 10 or later, x64**.

1. Download `Cerera-Setup-<version>-x64.exe`.
2. Run the installer, choose an installation folder and complete the setup.
3. Open Cerera using the desktop shortcut or the Start menu.

The installer includes the report editor, available in the Cerera Start menu folder.
For the portable build, extract the **entire** `Cerera-win32-x64` folder and run
`Cerera.exe`. Working data stays in your user profile.
The current installer is unsigned, so Windows may display a warning.

### Linux

You need a **64-bit system with glibc and a graphical desktop session**, on **x64 or ARM64**.
Check your architecture with `uname -m`: `x86_64` means x64; `aarch64` means ARM64.

1. Download the AppImage for your architecture.
2. Open a terminal in the download folder. Replace `FILE_NAME.AppImage` with
   the exact name of the downloaded file, then run:

   ```sh
   chmod +x "FILE_NAME.AppImage"
   "./FILE_NAME.AppImage"
   ```

3. If FUSE is unavailable, download `tar.gz` instead. Extract the entire archive,
   open a terminal in the extracted folder and run `./cerera`.

If the release includes `.deb` or `.rpm` files, install the appropriate package
using your system package manager. The report editor component is distributed
in `Cerera-ReportEditor-*` packages; its executable is `cerera-report-editor`.
Run the application as a regular user with the Chromium sandbox enabled.

### macOS

Project requirements: **macOS 13 Ventura or later**, on **Intel (x64)** or
**Apple Silicon (ARM64)**. Check your processor under Apple menu → **About This Mac**.

1. Download the `.dmg` for your processor.
2. Open the disk image and drag `Cerera.app` to **Applications**.
3. Launch Cerera from Applications.

The report editor component is available in the `Cerera-ReportEditor-*` package
as `Polya.app`. The current build uses an ad-hoc signature and is not notarized
by Apple. If Gatekeeper blocks a release you trust, allow it through the system
**Privacy & Security** settings.

> Linux and macOS builds and checks are configured in CI. Check the jobs for your
> release before downloading. See [platform support](Cerera/docs/platforms.md)
> for the full matrix and limitations.

## Run from source

You need **Node.js 24.7+**, npm and an internet connection to download dependencies.
Your Node.js version must support your operating system.

1. On GitHub, choose **Code → Download ZIP** and extract the archive. Alternatively,
   copy the HTTPS URL from **Code** and clone the repository with Git.
2. Open a terminal at the repository root, alongside `Cerera/` and `ReportEditor/`.
3. Run these commands in order in PowerShell on Windows or a terminal on Linux/macOS:

   ```sh
   npm ci --prefix ReportEditor
   npm ci --prefix Cerera
   npm run build --prefix ReportEditor
   npm run dev --prefix Cerera
   ```

The first launch builds the interface and opens Cerera. To open the report editor
component when needed, run `npm start --prefix ReportEditor`.
To reopen the main window after building it, run `npm start --prefix Cerera`.

The `Запустить.vbs`, `Запустить.sh` and `Запустить.command` scripts open a
**packaged build** for their platform. Package the application before using them.
See the [developer guide](CONTRIBUTING.md) for installer and portable build commands.

## Getting started

1. Create a local profile and a case.
2. Add materials, fill in systematisation cards and map connections on a graph.
3. Record hypotheses and link them to sources.
4. Prepare a report and export it as PDF.
5. Optionally, add your Gemini API key in Settings and open the assistant.

## Data

Materials are saved on your computer in the system application data directory.
Cerera encrypts its case storage. The report editor library and `.osr` files do
not use application-level encryption. See the [platform guide](Cerera/docs/platforms.md#аккаунты-и-данные)
for storage locations and transferring data between systems.

When you send a request to Gemini, your messages and the saved materials needed
for the response are sent to Google. You can use the assistant in read-only mode
or allow it to make changes.

## Documentation

- [Detailed Cerera feature guide](Cerera/README.md)
- [Report editor guide](ReportEditor/README.md)
- [Platforms, storage and builds](Cerera/docs/platforms.md)
- [Development, checks and packaging](CONTRIBUTING.md)
- [Publishing the repository and releases on GitHub](.github/PUBLISHING.md)

## License

Cerera is licensed under the [MIT License](LICENSE).

Copyright (c) 2026 Cerera contributors.

Bundled font licenses are in `ReportEditor/public/licenses/`. Third-party dependencies
remain subject to their respective licenses.
