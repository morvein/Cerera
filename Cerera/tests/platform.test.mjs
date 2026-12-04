import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deviceProtection } from '../desktop/device-protection.mjs';
import { boardClipboardType, readBoardClipboard } from '../desktop/board-clipboard.mjs';

test('remembered sessions use OS protection on Windows, macOS and secure Linux desktops', async () => {
  for (const platform of ['win32', 'darwin', 'linux']) {
    for (const backend of platform === 'linux' ? ['gnome_libsecret', 'kwallet', 'kwallet5', 'kwallet6'] : ['unused']) {
      const storage = {
        async isAsyncEncryptionAvailable() { return true; },
        getSelectedStorageBackend() { return backend; },
        async encryptStringAsync(text) { return Buffer.from(text); },
        async decryptStringAsync(bytes) { return { result: bytes.toString() }; },
      };
      const protection = deviceProtection(storage, platform);
      assert.equal(await protection.decrypt(await protection.encrypt('protected session')), 'protected session');
    }
  }
});

test('missing Linux keyrings never persist or resume a vault key with plaintext fallback', async () => {
  for (const backend of ['basic_text', 'unknown']) {
    let accessed = false;
    const storage = {
      async isAsyncEncryptionAvailable() { return true; },
      getSelectedStorageBackend() { return backend; },
      async encryptStringAsync() { accessed = true; },
      async decryptStringAsync() { accessed = true; },
    };
    const protection = deviceProtection(storage, 'linux');
    await assert.rejects(protection.encrypt('secret'), /keyring/);
    await assert.rejects(protection.decrypt(Buffer.from('secret')), /keyring/);
    assert.equal(accessed, false);
  }
  await assert.rejects(deviceProtection({ async isAsyncEncryptionAvailable() { return false; } }, 'darwin').encrypt('secret'), /unavailable/);
});

test('async clipboard returns text, custom selections and PNG data without removed Electron APIs', async () => {
  const clipboard = (type, blob) => ({
    async read() { return type ? [{ types: [type], async getType() { return blob; } }] : []; },
    async readText() { return 'Plain text'; },
  });
  assert.deepEqual(await readBoardClipboard(clipboard()), { kind: 'text', text: 'Plain text' });
  const token = '01234567-89ab-4def-8012-3456789abcde';
  assert.deepEqual(await readBoardClipboard(clipboard(boardClipboardType, new Blob([token]))), { kind: 'selection', token });
  await assert.rejects(readBoardClipboard(clipboard(boardClipboardType, new Blob(['invalid']))), /Invalid/);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+c5KsAAAAASUVORK5CYII=', 'base64');
  assert.deepEqual(await readBoardClipboard(clipboard('image/png', new Blob([png]))), { kind: 'image', data: png });
  const huge = Buffer.from(png);
  huge.writeUInt32BE(100_000, 16);
  huge.writeUInt32BE(100_000, 20);
  await assert.rejects(readBoardClipboard(clipboard('image/png', new Blob([huge]))), /too large/);
});
