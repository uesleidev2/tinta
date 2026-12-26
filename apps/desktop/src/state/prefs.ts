import { createLogger } from '@tinta/shared';
import type { Language } from '../i18n/index.js';

const log = createLogger('prefs');
const KEY = 'tinta.prefs.v1';

export interface Prefs {
  theme?: 'light' | 'dark' | 'system';
  language?: Language;
  displayName?: string;
  customColors?: Array<string | null>;
  uiStyle?: UiStyle;
}

export type UiStyle = 'modern' | 'classic';

/**
 * True on Windows 10 (Chromium reports platformVersion 1-12 there, 13+ on Windows 11), so first-time
 * Windows 10 users start in the look they know.
 */
export async function isWindows10(): Promise<boolean> {
  const data = (navigator as Navigator & { userAgentData?: { platform: string; getHighEntropyValues(hints: string[]): Promise<{ platformVersion?: string }> } }).userAgentData;
  if (!data || data.platform !== 'Windows') return false;
  try {
    const { platformVersion = '' } = await data.getHighEntropyValues(['platformVersion']);
    const major = Number.parseInt(platformVersion.split('.')[0] ?? '', 10);
    return major > 0 && major < 13;
  } catch {
    return false;
  }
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
