import { MAX_NAME_LENGTH } from '@tinta/shared';
import { useT } from '../i18n/runtime.js';
import { setApp, useApp, type ThemePref } from '../state/store.js';
import { ChevronLeftIcon } from '../ui/icons.js';

const VERSION = '0.1.0';

/** Full-page settings like Paint's: theme, language, display name, about. */
export function SettingsPage() {
  const t = useT();
  const theme = useApp((s) => s.theme);
  const language = useApp((s) => s.language);
  const name = useApp((s) => s.displayName);
  const uiStyle = useApp((s) => s.uiStyle);
  const themes: Array<[ThemePref, string]> = [
    ['light', t('settings.themeLight')],
    ['dark', t('settings.themeDark')],
    ['system', t('settings.themeSystem')],
  ];
  return (
    <div className="settings-page">
      <div className="settings-page__inner">
        <div className="settings-page__header">
          <button type="button" className="icon-button" aria-label={t('settings.back')} data-tooltip={t('settings.back')} onClick={() => setApp({ settingsOpen: false })}>
            <ChevronLeftIcon />
          </button>
          <h1 className="settings-page__title">{t('settings.title')}</h1>
        </div>

        <section className="settings-card">
          <h2 className="settings-card__title">{t('settings.ui')}</h2>
          <div className="radio-group" role="radiogroup" aria-label={t('settings.ui')}>
            {(['modern', 'classic'] as const).map((value) => (
              <label key={value} className="radio">
                <input type="radio" name="ui" checked={uiStyle === value} onChange={() => setApp({ uiStyle: value })} />
                <span>{t(value === 'modern' ? 'settings.uiModern' : 'settings.uiClassic')}</span>
              </label>
            ))}
          </div>
          <p className="settings-card__text">{t('settings.uiHint')}</p>
        </section>

        <section className="settings-card">
          <h2 className="settings-card__title">{t('settings.appearance')}</h2>
          <div className="radio-group" role="radiogroup" aria-label={t('settings.appearance')}>
            {themes.map(([value, label]) => (
              <label key={value} className="radio">
                <input type="radio" name="theme" disabled={uiStyle === 'classic'} checked={theme === value} onChange={() => setApp({ theme: value })} />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </section>

        <section className="settings-card settings-card--row">
          <h2 className="settings-card__title">{t('settings.language')}</h2>
          <select className="combo" value={language} aria-label={t('settings.language')} onChange={(e) => setApp({ language: e.target.value as 'en' | 'pt' })}>
            <option value="pt">Português (Brasil)</option>
            <option value="en">English</option>
          </select>
        </section>

        <section className="settings-card settings-card--row">
          <h2 className="settings-card__title">{t('settings.profile')}</h2>
          <input className="text-input settings-card__input" type="text" value={name} maxLength={MAX_NAME_LENGTH} onChange={(e) => setApp({ displayName: e.target.value })} />
        </section>

        <section className="settings-card">
          <h2 className="settings-card__title">{t('settings.about')}</h2>
          <p className="settings-card__text">{t('settings.aboutText')}</p>
          <p className="settings-card__meta">{t('settings.version', { version: VERSION })}</p>
        </section>
      </div>
    </div>
  );
}
