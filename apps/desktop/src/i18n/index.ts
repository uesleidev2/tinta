import { en, type StringKey, type Strings } from './en.js';
import { pt } from './pt.js';

export type Language = 'en' | 'pt';
export type { StringKey };

const dictionaries: Record<Language, Strings> = { en, pt };

export function detectLanguage(): Language {
  const langs = typeof navigator !== 'undefined' ? navigator.languages : [];
  return langs.some((l) => l.toLowerCase().startsWith('pt')) ? 'pt' : 'en';
}

export type Translate = (key: StringKey, vars?: Record<string, string | number>) => string;

export function createTranslator(language: Language): Translate {
  const dict = dictionaries[language];
  return (key, vars) => {
    let text = dict[key];
    if (vars) {
      for (const [name, value] of Object.entries(vars)) text = text.replaceAll(`{${name}}`, String(value));
    }
    return text;
  };
}
