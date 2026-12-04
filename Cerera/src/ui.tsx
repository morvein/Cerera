// Localized interface
import { t, useLanguage } from "./i18n";
import { useEffect, useRef, type ReactNode } from 'react';
import { AlertCircle, ChevronRight, Moon, Sun, X } from 'lucide-react';
import { statusName, type CaseStatus, type Theme } from './api';

export function ThemeButton({ theme, onToggle }: { theme: Theme; onToggle: () => void }) {
  useLanguage();
  const label = `Switch to ${theme === 'light' ? 'dark' : 'light'} theme`;
  return <button type="button" className="icon-button" aria-label={t(label)} title={t(label)} onClick={onToggle}>
    {theme === 'light' ? <Moon size={17} /> : <Sun size={17} />}
  </button>;
}

export function Status({ status }: { status: CaseStatus }) {
  useLanguage();
  return <span className={`status status-${status}`}><i aria-hidden="true" />{t(statusName[status])}</span>;
}

export function ErrorMessage({ message }: { message: string }) {
  useLanguage();
  return message && <p role="alert" className="error-message"><AlertCircle size={15} />{t(message)}</p>;
}

export function Dialog({ title, children, onClose, busy = false }: {
  title: string; children: ReactNode; onClose: () => void; busy?: boolean;
}) {
  useLanguage();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return <dialog ref={ref} aria-labelledby="dialog-title" onCancel={(event) => {
    event.preventDefault();
    if (!busy) onClose();
  }}>
    <div className="dialog-header"><h2 id="dialog-title">{t(title)}</h2><button className="icon-button" disabled={busy} aria-label={t("Close dialog")} onClick={onClose}><X size={18} /></button></div>
    {children}
  </dialog>;
}

export function Breadcrumb({ label, caseTitle, onCases }: { label: string; caseTitle?: string; onCases: () => void }) {
  useLanguage();
  return <div className="breadcrumbs" aria-label={t("Breadcrumb")}>
    {caseTitle && <><button onClick={onCases}>{t("Investigations")}</button><ChevronRight size={13} /><span className="breadcrumb-case">{caseTitle}</span><ChevronRight size={13} /></>}
    <span aria-current="page">{t(label)}</span>
  </div>;
}
