import { useSyncExternalStore } from 'react';
import { MAX_FONT_SIZE } from '@tinta/shared';
import { useT } from '../../i18n/runtime.js';
import { getApp, setApp, useApp, type TextSettings } from '../../state/store.js';
import { ComboBox } from '../../ui/ComboBox.js';

export const FONTS = ['Segoe UI', 'Arial', 'Calibri', 'Cambria', 'Comic Sans MS', 'Consolas', 'Courier New', 'Georgia', 'Impact', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana'] as const;
export const FONT_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 72, 96, 144] as const;

interface LocalFontsWindow {
  queryLocalFonts?: () => Promise<Array<{ family: string }>>;
}

let installedFonts: readonly string[] = FONTS;
let fontsRequested = false;
const fontListeners = new Set<() => void>();

/** Asks the browser for every installed font family once (Chromium's Local Font Access); keeps the defaults otherwise. */
function loadInstalledFonts(): void {
  const query = (window as LocalFontsWindow).queryLocalFonts;
  if (fontsRequested || !query) return;
  fontsRequested = true;
  query()
    .then((fonts) => {
      const families = [...new Set([...FONTS, ...fonts.map((f) => f.family)])].sort((a, b) => a.localeCompare(b));
      if (families.length > FONTS.length) {
        installedFonts = families;
        for (const listener of fontListeners) listener();
      }
    })
    .catch(() => undefined);
}

function useInstalledFonts(): readonly string[] {
  return useSyncExternalStore(
    (listener) => {
      fontListeners.add(listener);
      return () => fontListeners.delete(listener);
    },
    () => installedFonts,
  );
}

export function updateText(patch: Partial<TextSettings>): void {
  setApp({ text: { ...getApp().text, ...patch } });
}

export function parseFontSize(text: string): number | null {
  const n = Math.round(Number(text.replace(',', '.')));
  return Number.isFinite(n) && n >= 1 && n <= MAX_FONT_SIZE ? n : null;
}

/** Font family and size boxes shared by both looks. */
export function FontBoxes({ className }: { className?: string }) {
  const t = useT();
  const text = useApp((s) => s.text);
  const installed = useInstalledFonts();
  const fonts: readonly string[] = installed.includes(text.fontFamily) ? installed : [text.fontFamily, ...installed];
  return (
    <>
      <ComboBox
        className={'combobox--font' + (className ? ' ' + className : '')}
        label={t('text.font')}
        value={text.fontFamily}
        options={fonts}
        onChange={(fontFamily) => updateText({ fontFamily })}
        parse={(typed) => fonts.find((f) => f.toLowerCase() === typed.toLowerCase()) ?? null}
        onOpen={loadInstalledFonts}
        optionStyle={(f) => ({ fontFamily: f })}
        inputStyle={{ fontFamily: text.fontFamily }}
      />
      <ComboBox
        className={'combobox--size' + (className ? ' ' + className : '')}
        label={t('text.size')}
        value={text.fontSize}
        options={FONT_SIZES}
        onChange={(fontSize) => updateText({ fontSize })}
        parse={parseFontSize}
      />
    </>
  );
}

/** Paint 11's text toolbar: floats over the top of the workspace while the Text tool is active. */
export function TextBar() {
  const t = useT();
  const tool = useApp((s) => s.tool);
  const text = useApp((s) => s.text);
  const pt = useApp((s) => s.language) === 'pt';
  if (tool !== 'text') return null;
  const toggle = (key: 'bold' | 'italic' | 'underline' | 'strikethrough', label: string, glyph: React.ReactNode, shortcut?: string) => (
    <button
      type="button"
      className={'rb-button rb-button--small' + (text[key] ? ' is-selected' : '')}
      aria-label={label}
      aria-pressed={text[key]}
      data-tooltip={shortcut ? `${label} (${shortcut})` : label}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => updateText({ [key]: !text[key] })}
    >
      {glyph}
    </button>
  );
  return (
    <div className="text-bar" role="toolbar" aria-label={t('tool.text')}>
      <FontBoxes />
      <span className="text-bar__divider" />
      {toggle('bold', t('text.bold'), <b>{pt ? 'N' : 'B'}</b>, 'Ctrl+B')}
      {toggle('italic', t('text.italic'), <i style={{ fontFamily: 'Georgia, serif' }}>I</i>, 'Ctrl+I')}
      {toggle('underline', t('text.underline'), <u>{pt ? 'S' : 'U'}</u>, 'Ctrl+U')}
      {toggle('strikethrough', t('text.strikethrough'), <s>S</s>)}
      <span className="text-bar__divider" />
      <button
        type="button"
        className={'rb-button rb-button--text-bg' + (text.background ? ' is-selected' : '')}
        aria-label={t('text.background')}
        aria-pressed={text.background}
        data-tooltip={t('text.background')}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => updateText({ background: !text.background })}
      >
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
          <rect x="2.5" y="3.5" width="15" height="13" rx="1" fill={text.background ? 'currentColor' : 'none'} fillOpacity="0.18" stroke="currentColor" />
          <path d="M7 13.5l3-7 3 7M8.2 11h3.6" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    </div>
  );
}
