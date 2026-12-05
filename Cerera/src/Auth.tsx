// Localized interface
import { t, useLanguage } from "./i18n";
import { LanguageSelect, getLanguage } from './i18n';
import { useState, type FormEvent } from 'react';
import { ArrowRight, Eye, EyeOff, LockKeyhole } from 'lucide-react';
import { api, errorText, type Profile, type Theme, type ThemePreference } from './api';
import { ErrorMessage, ThemeButton } from './ui';
import { Wordmark } from './Wordmark';

export function Auth({ theme, themePreference, onTheme, onProfile, initialError }: {
  theme: Theme; themePreference: ThemePreference; onTheme: () => void; onProfile: (profile: Profile) => void; initialError: string;
}) {
  useLanguage();
  const [creating, setCreating] = useState(false);
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState(initialError);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const username = String(data.get('username'));
    const password = String(data.get('password'));
    setBusy(true);
    setError('');
    try {
      const profile = creating
        ? await api.register({ username, password, confirmPassword: String(data.get('confirmation')), theme: themePreference, language:getLanguage() })
        : await api.signIn({ username, password, remember: data.get('remember') === 'on' });
      onProfile(profile);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return <div className="auth-page">
    <header className="auth-header"><Wordmark /><div className="auth-language"><LanguageSelect/><ThemeButton theme={theme} onToggle={onTheme} /></div></header>
    <main className="auth-main">
      <div className="auth-content">
        <h1>{creating ? t("Create local account") : t("Welcome back")}</h1>
        <p className="auth-intro">{creating ? t("Set up an encrypted workspace on this device.") : t("Sign in to your investigation workspace.")}</p>
        <form key={String(creating)} onSubmit={submit} className="form-stack">
          <label>{t("Username")}<input name="username" placeholder={t("Enter your username")} maxLength={32} autoComplete="username" required /></label>
          <label>{t("Password")}<span className="password-field">
            <input name="password" placeholder={creating ? t("At least 10 characters") : t("Enter your password")} type={visible ? 'text' : 'password'}
              minLength={creating ? 10 : undefined} maxLength={128} autoComplete={creating ? 'new-password' : 'current-password'} required />
            <button type="button" className="icon-button" aria-label={visible ? t("Hide password") : t("Show password")} onClick={() => setVisible(!visible)}>
              {visible ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </span></label>
          {creating ? <label>{t("Confirm password")}<input name="confirmation" type="password" autoComplete="new-password" required maxLength={128} /></label>
            : <label className="check-label"><input name="remember" type="checkbox" />{t("Remember me on this device")}</label>}
          <ErrorMessage message={error} />
          <button type="submit" className="primary auth-submit" disabled={busy}>
            {busy ? t("Please wait…") : creating ? t("Create account") : t("Sign in")} <ArrowRight size={16} />
          </button>
        </form>
        <button className="text-button auth-switch" disabled={busy} onClick={() => { setCreating(!creating); setVisible(false); setError(''); }}>
          {creating ? t("Back to sign in") : t("Create local account")}
        </button>
      </div>
    </main>
    <footer className="auth-footer"><LockKeyhole size={13} /> {t(" Your workspace is stored locally on this device.")}</footer>
  </div>;
}
