// Do not remember vault keys using Electron's plaintext fallback on Linux.
// Password sign-in remains available when the desktop has no secure keyring.
export function deviceProtection(storage, platform = process.platform) {
  async function requireProtection() {
    if (!['win32', 'darwin', 'linux'].includes(platform) || !await storage.isAsyncEncryptionAvailable()) {
      throw new Error('System credential protection unavailable');
    }
    if (platform === 'linux' && !['gnome_libsecret', 'kwallet', 'kwallet5', 'kwallet6'].includes(storage.getSelectedStorageBackend())) {
      throw new Error('A secure Linux keyring is required');
    }
  }
  return {
    async encrypt(value) { await requireProtection(); return storage.encryptStringAsync(value); },
    async decrypt(value) { await requireProtection(); return (await storage.decryptStringAsync(value)).result; },
  };
}
