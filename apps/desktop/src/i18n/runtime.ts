import { useMemo } from 'react';
import { getApp, useApp } from '../state/store.js';
import { createTranslator, type Translate } from './index.js';

export function useT(): Translate {
  const language = useApp((s) => s.language);
  return useMemo(() => createTranslator(language), [language]);
}

/** Translator for non-React code; reads the current language each call. */
export const tr: Translate = (key, vars) => createTranslator(getApp().language)(key, vars);
