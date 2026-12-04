import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const { values, positionals } = parseArgs({ allowPositionals: true, options: {
  arch: { type: 'string', default: process.arch }, dir: { type: 'boolean', default: false },
  'electron-dist': { type: 'string' },
  'project-url': { type: 'string', default: process.env.CERERA_PROJECT_URL },
} });
const platform = positionals[0];
if (positionals.length !== 1 || !['linux', 'darwin'].includes(platform) || !['x64', 'arm64'].includes(values.arch)) {
  throw new Error('Usage: node scripts/package-component.mjs linux|darwin [--arch=x64|arm64] [--dir]');
}
// Argon2's native optional dependency is installed for the build machine. A
// foreign architecture must be built in its native runner, never repackaged.
if (platform !== process.platform || values.arch !== process.arch) {
  throw new Error(`Build ${platform}/${values.arch} on a matching native host. Current host: ${process.platform}/${process.arch}.`);
}
const root = process.cwd();
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
if (!['cerera', 'polya-report-editor'].includes(manifest.name)) throw new Error('Run from Cerera or ReportEditor.');
const args = [join(root, 'node_modules/electron-builder/cli.js'), platform === 'darwin' ? '--mac' : '--linux'];
if (values['project-url']) {
  const url = new URL(values['project-url']);
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Project URL must be a public HTTPS URL.');
  if (platform === 'linux' && !values.dir) args.push('AppImage', 'tar.gz', 'deb', 'rpm');
  args.push(`--config.extraMetadata.homepage=${url.href}`);
} else if (platform === 'linux' && !values.dir) {
  console.log('Building AppImage and tar.gz. Set CERERA_PROJECT_URL to include DEB/RPM packages.');
}
args.push(`--${values.arch}`, '--publish=never');
if (values.dir) args.push('--dir');
if (values['electron-dist']) args.push(`--config.electronDist=${values['electron-dist']}`);
const result = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit', windowsHide: true });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
