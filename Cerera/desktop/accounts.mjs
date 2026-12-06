import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { passwordKey, seal, unseal } from './crypto.mjs';
import { openRegistry, openVault, transaction } from './database.mjs';
import { InputError, Investigations } from './investigations.mjs';
import { Graphs, normalizeConnectionAppearance, normalizeTextStyle } from './graphs.mjs';

const keepFor = 30 * 24 * 60 * 60 * 1000;
const defaults = { theme: 'system', themeVersion: 1, caseView: 'bubbles', compact: false, reducedMotion: false, language:'en' };
const dummySalt = randomBytes(16);
const accountContext = (id) => `cerera:v1:account:${id}`;

function validateNewPassword(password) {
  if (typeof password !== 'string' || password.length < 10 || password.length > 128) {
    throw new InputError('Use between 10 and 128 characters for your password.');
  }
}

function usernameInfo(input) {
  const username = typeof input === 'string' ? input.trim().normalize('NFKC') : '';
  if (!/^[\p{L}\p{N}_.-]{3,32}$/u.test(username)) {
    throw new InputError('Use 3–32 letters, numbers, underscores, periods or hyphens for your username.');
  }
  return { username, usernameKey: username.toLowerCase() };
}

export class Accounts {
  constructor(directory, deviceProtection) {
    this.vaults = join(directory, 'profiles');
    mkdirSync(this.vaults, { recursive: true });
    this.registry = openRegistry(join(directory, 'accounts.sqlite'));
    this.deviceProtection = deviceProtection;
    this.session = null;
  }

  requireSession() {
    if (!this.session) throw new InputError('Sign in to access your workspace.');
    return this.session;
  }

  activate(account, key, create = false) {
    const path = join(this.vaults, `${account.id}.sqlite`);
    if (!create && !existsSync(path)) throw new InputError('The workspace file is missing from this device.');
    const db = openVault(path);
    try {
      const cases = new Investigations(db, key, account.id);
      this.session = { account, key, db, cases, graphs: new Graphs(cases) };
    } catch (error) {
      db.close();
      throw error;
    }
  }

  lock() {
    if (!this.session) return;
    const session = this.session;
    this.session = null;
    session.key.fill(0);
    session.db.close();
  }

  clearRemembered() {
    this.registry.prepare('DELETE FROM remembered_session').run();
  }

  signOut() {
    this.clearRemembered();
    this.lock();
  }

  close() {
    this.lock();
    this.registry.close();
  }

  async register(input) {
    if (this.session) throw new InputError('Sign out before creating another account.');
    const { username, usernameKey } = usernameInfo(input?.username);
    const password = input?.password;
    validateNewPassword(password);
    if (password !== input.confirmPassword) throw new InputError('The passwords do not match.');
    if (this.registry.prepare('SELECT id FROM accounts WHERE username_key = ?').get(usernameKey)) {
      throw new InputError('An account with this username already exists.');
    }
    const account = { id: randomUUID(), username };
    const salt = randomBytes(16);
    const derived = await passwordKey(password, salt);
    const key = randomBytes(32);
    try {
      this.activate(account, key, true);
      const profile = this.preferences({ theme: ['light', 'dark'].includes(input.theme) ? input.theme : 'system', language:input.language==='ru'?'ru':'en' });
      transaction(this.registry, () => {
        this.registry.prepare('INSERT INTO accounts VALUES (?, ?, ?, ?, ?, ?)')
          .run(account.id, username, usernameKey, salt, seal(derived, accountContext(account.id), key), new Date().toISOString());
        this.clearRemembered();
      });
      return profile;
    } catch (error) {
      this.lock();
      key.fill(0);
      throw error;
    } finally {
      derived.fill(0);
    }
  }

  async unlock(account, password) {
    if (typeof password !== 'string' || !password || password.length > 128) {
      throw new InputError('Incorrect username or password.');
    }
    const derived = await passwordKey(password, account?.salt ?? dummySalt);
    try {
      if (!account) throw new Error('Unknown account');
      return unseal(derived, accountContext(account.id), account.wrapped_key);
    } catch {
      throw new InputError('Incorrect username or password.');
    } finally {
      derived.fill(0);
    }
  }

  async signIn(input) {
    if (this.session) throw new InputError('Sign out before switching accounts.');
    const lookup = typeof input?.username === 'string' ? input.username.slice(0, 128).trim().normalize('NFKC').toLowerCase() : '';
    const account = this.registry.prepare('SELECT * FROM accounts WHERE username_key = ?').get(lookup);
    const key = await this.unlock(account, input?.password);
    try {
      this.activate(account, key);
      const profile = this.profile();
      if (input.remember === true) {
        try {
          const token = await this.deviceProtection.encrypt(JSON.stringify({
            id: account.id, key: key.toString('base64'), expires: Date.now() + keepFor,
          }));
          this.registry.prepare('INSERT OR REPLACE INTO remembered_session VALUES (1, ?)').run(token);
        } catch {
          this.clearRemembered();
          return { ...profile, notice: 'Signed in. The system could not securely remember this session.' };
        }
      } else {
        this.clearRemembered();
      }
      return profile;
    } catch (error) {
      this.lock();
      key.fill(0);
      throw error;
    }
  }

  async resume() {
    if (this.session) return this.profile();
    const row = this.registry.prepare('SELECT token FROM remembered_session WHERE slot = 1').get();
    if (!row) return null;
    let key;
    try {
      const saved = JSON.parse(await this.deviceProtection.decrypt(Buffer.from(row.token)));
      if (!saved || typeof saved !== 'object' || typeof saved.id !== 'string'
        || !/^[0-9a-f-]{36}$/i.test(saved.id) || !Number.isFinite(saved.expires) || saved.expires <= Date.now()
        || typeof saved.key !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(saved.key)) throw new Error('Invalid session');
      const account = this.registry.prepare('SELECT id, username FROM accounts WHERE id = ?').get(saved.id);
      if (!account) throw new Error('Unknown account');
      key = Buffer.from(saved.key, 'base64');
      this.activate(account, key);
      return this.profile();
    } catch {
      this.lock();
      key?.fill(0);
      this.clearRemembered();
      return null;
    }
  }

  profile() {
    const { account, db, cases } = this.requireSession();
    const row = db.prepare("SELECT payload FROM settings WHERE id = 'appearance'").get();
    const stored = row ? cases.decode('settings:appearance', row.payload) : {};
    const preferences = { ...defaults, ...stored };
    // Existing profiles used a forced light/dark default. Start them in OS mode once.
    if (stored.themeVersion !== defaults.themeVersion) preferences.theme = 'system';
    preferences.themeVersion = defaults.themeVersion;
    return { username: account.username, preferences };
  }

  preferences(input) {
    const { db, cases } = this.requireSession();
    const profile = this.profile();
    const preferences = { ...profile.preferences };
    if (['light', 'dark', 'system'].includes(input?.theme)) preferences.theme = input.theme;
    if (input?.canvasTextStyle !== undefined) preferences.canvasTextStyle = normalizeTextStyle(input.canvasTextStyle);
    if (input?.canvasConnectionStyle !== undefined) preferences.canvasConnectionStyle = normalizeConnectionAppearance(input.canvasConnectionStyle);
    if (input?.caseView === 'bubbles' || input?.caseView === 'list') preferences.caseView = input.caseView;
    if (typeof input?.compact === 'boolean') preferences.compact = input.compact;
    if (typeof input?.reducedMotion === 'boolean') preferences.reducedMotion = input.reducedMotion;
    if (input?.language==='en'||input?.language==='ru') preferences.language=input.language;
    db.prepare("INSERT OR REPLACE INTO settings VALUES ('appearance', ?)")
      .run(cases.encode('settings:appearance', preferences));
    return { ...profile, preferences };
  }

  async changePassword(input) {
    const { account, key } = this.requireSession();
    validateNewPassword(input?.newPassword);
    const stored = this.registry.prepare('SELECT * FROM accounts WHERE id = ?').get(account.id);
    const verification = await this.unlock(stored, input.currentPassword);
    verification.fill(0);
    const salt = randomBytes(16);
    const derived = await passwordKey(input.newPassword, salt);
    try {
      transaction(this.registry, () => {
        this.registry.prepare('UPDATE accounts SET salt = ?, wrapped_key = ? WHERE id = ?')
          .run(salt, seal(derived, accountContext(account.id), key), account.id);
        this.clearRemembered();
      });
    } finally {
      derived.fill(0);
    }
  }
}
