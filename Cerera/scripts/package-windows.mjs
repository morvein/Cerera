import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { access, mkdir, mkdtemp, rename, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { packager } from '@electron/packager';
import checksums from 'electron/checksums.json' with { type: 'json' };
import electron from 'electron/package.json' with { type: 'json' };
import manifest from '../package.json' with { type: 'json' };

const { values } = parseArgs({ options: { 'electron-zip-dir': { type: 'string' } } });
const electronZipDir = values['electron-zip-dir'];

if (electronZipDir) {
  const name = `electron-v${electron.version}-win32-x64.zip`;
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(join(electronZipDir, name))) hash.update(chunk);
  if (hash.digest('hex') !== checksums[name]) throw new Error(`Checksum mismatch for ${name}`);
}

// A running Windows bundle can hold files open. Publish the next build after it is complete.
const release = resolve('release');
await mkdir(release, { recursive: true });
const buildRoot = await mkdtemp(join(release, `build-${manifest.version}-`));
const [bundle] = await packager({
  dir: '.', name: 'Cerera', platform: 'win32', arch: 'x64', out: buildRoot,
  icon: resolve('build/icon.ico'),
  asar: { unpack: '**/*.node' },
  electronZipDir,
  download: { checksums },
  // Only runtime files may enter a public bundle. New local folders must not
  // silently ship profiles, exports, credentials or verification artifacts.
  ignore: path => path !== '' && !/^\/(?:dist|desktop|node_modules)(?:\/|$)/.test(path) && path !== '/package.json',
});

await access(join(bundle, 'Cerera.exe'));
await access(join(bundle, 'resources', 'app.asar'));
const marker = join(buildRoot, 'active-build.txt');
await writeFile(marker, `${basename(buildRoot)}\r\n`, 'ascii');
await rename(marker, join(release, 'active-build.txt'));
console.log(`Built ${bundle}`);
