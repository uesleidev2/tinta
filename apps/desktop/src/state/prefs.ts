import { createLogger } from '@tinta/shared';
import type { Language } from '../i18n/index.js';

const log = createLogger('prefs');
const KEY = 'tinta.prefs.v1';

export interface Prefs {
  theme?: 'light' | 'dark' | 'system';
  language?: Language;
  displayName?: string;
  customColors?: Array<string | null>;
}

export function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null ? (parsed as Prefs) : {};
  } catch (error) {
    log.warn('could not read preferences', error);
    return {};
  }
}

export function savePrefs(prefs: Prefs): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch (error) {
    log.warn('could not save preferences', error);
  }
}
