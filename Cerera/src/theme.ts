import { useSyncExternalStore } from 'react';
import type { Theme } from './api';

const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');
const subscribe = (listener: () => void) => {
  systemTheme.addEventListener('change', listener);
  return () => systemTheme.removeEventListener('change', listener);
};
const snapshot = (): Theme => systemTheme.matches ? 'dark' : 'light';

export function useSystemTheme() {
  return useSyncExternalStore(subscribe, snapshot);
}
