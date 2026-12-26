import { useState } from 'react';
import { AUTO_SIGNALING, isMqttSignalingUrl } from '@tinta/multiplayer';
import { MAX_NAME_LENGTH } from '@tinta/shared';
import { customServer, setCustomServer, signalingUrl, toSignalingUrl } from '../editor/collab.js';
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
                <input type="radio" name="theme" checked={theme === value} onChange={() => setApp({ theme: value })} />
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

        <CollabSettings />

        <section className="settings-card">
          <h2 className="settings-card__title">{t('settings.about')}</h2>
          <p className="settings-card__text">{t('settings.aboutText')}</p>
          <p className="settings-card__meta">{t('settings.version', { version: VERSION })}</p>
        </section>
      </div>
    </div>
  );
}

/** Signaling backend override (Settings → Collaboration → Custom server). Applies to the next room. */
function CollabSettings() {
  const t = useT();
  const [value, setValue] = useState(customServer);
  const [active, setActive] = useState(signalingUrl);
  const invalid = value.trim() !== '' && toSignalingUrl(value) === null;
  const save = (): void => {
    if (invalid) return;
    setCustomServer(value);
    setActive(signalingUrl());
  };
  const status = isMqttSignalingUrl(active)
    ? t('settings.backendMqtt')
    : active.startsWith(AUTO_SIGNALING)
      ? t('settings.backendAuto')
      : t('settings.backendServer', { server: active });
  return (
    <section className="settings-card">
      <h2 className="settings-card__title">{t('settings.collab')}</h2>
      <div className="settings-card--row">
        <label className="settings-card__text" htmlFor="settings-custom-server">
          {t('settings.customServer')}
        </label>
        <input
          id="settings-custom-server"
          className="text-input settings-card__input"
          type="text"
          inputMode="url"
          spellCheck={false}
          autoComplete="off"
          value={value}
          placeholder={t('settings.customServerPlaceholder')}
          aria-invalid={invalid}
          onChange={(e) => setValue(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === 'Enter') save();
          }}
        />
      </div>
      {invalid ? (
        <p className="settings-card__text" role="alert">
          {t('settings.customServerInvalid')}
        </p>
      ) : null}
      <p className="settings-card__text">{t('settings.customServerHint')}</p>
      <p className="settings-card__meta">{status}</p>
    </section>
  );
}
