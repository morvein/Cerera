import { mkdir, mkdtemp } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { spawn } from 'node:child_process';
import electron from 'electron';

await mkdir('.verify', { recursive: true });
const profile = await mkdtemp(join(resolve('.verify'), 'desktop-'));
const child = spawn(electron, ['.'], {
  env: { ...process.env, POLYA_TEST:'1', POLYA_DATA_DIR:profile },
  stdio:'inherit', windowsHide:true,
});
const deadline = setTimeout(() => { console.error('Desktop scenario exceeded 150 seconds.'); child.kill(); }, 150_000);
child.on('exit', code => { clearTimeout(deadline); process.exitCode = code ?? 1; console.log(`Artifacts: ${profile}`); });
child.on('error', error => { clearTimeout(deadline); console.error(error); process.exitCode = 1; });
