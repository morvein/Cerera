import { spawnSync } from 'node:child_process';
import { access, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { 'electron-dist': { type: 'string' } } });
if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('Build the Windows x64 installer on Windows x64.');
const root = fileURLToPath(new URL('../', import.meta.url));
const npm = process.env.npm_execpath;
if (!npm) throw new Error('Run npm run package:installer from the Cerera directory.');

function run(component, args) {
  const result = spawnSync(process.execPath, args, { cwd: join(root, component), stdio: 'inherit', windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${component} build failed (${result.status}).`);
}
for (const component of ['ReportEditor', 'Cerera']) run(component, [npm, 'run', 'build']);
const dist = values['electron-dist'] ? [`--config.electronDist=${values['electron-dist']}`] : [];
run('ReportEditor', [join(root, 'ReportEditor/node_modules/electron-builder/cli.js'), '--win', '--x64', '--dir', '--publish=never', ...dist]);
await access(join(root, 'ReportEditor/release/win-unpacked/Polya.exe'));
await access(join(root, 'ReportEditor/release/win-unpacked/resources/app.asar'));
run('Cerera', [join(root, 'Cerera/node_modules/electron-builder/cli.js'), '--win', 'nsis', '--x64', '--publish=never', ...dist]);
const manifest = JSON.parse(await readFile(join(root, 'Cerera/package.json'), 'utf8'));
const installer = join(root, 'Cerera/release', `Cerera-Setup-${manifest.version}-x64.exe`);
await access(installer);
console.log(`Cerera installer: ${installer}`);
