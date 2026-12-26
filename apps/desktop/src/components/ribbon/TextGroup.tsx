import { useT } from '../../i18n/runtime.js';
import { getApp, setApp, useApp, type TextSettings } from '../../state/store.js';
import { RibbonGroup } from './parts.js';

const FONTS = ['Segoe UI', 'Arial', 'Calibri', 'Cambria', 'Comic Sans MS', 'Consolas', 'Courier New', 'Georgia', 'Impact', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana'];
const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 72, 96, 144];

function update(patch: Partial<TextSettings>): void {
  setApp({ text: { ...getApp().text, ...patch } });
}

/** Contextual group shown while the Text tool is active. */
export function TextGroup() {
  const t = useT();
  const text = useApp((s) => s.text);
  const toggle = (key: 'bold' | 'italic' | 'underline' | 'strikethrough', label: string, glyph: React.ReactNode, shortcut?: string) => (
    <button
      type="button"
      className={'rb-button rb-button--small' + (text[key] ? ' is-selected' : '')}
      aria-label={label}
      aria-pressed={text[key]}
      data-tooltip={shortcut ? `${label} (${shortcut})` : label}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => update({ [key]: !text[key] })}
    >
      {glyph}
    </button>
  );

  return (
    <RibbonGroup label={t('tool.text')} className="ribbon-group--text">
      <div className="text-group">
        <div className="text-group__row">
          <select
            className="combo combo--font"
            aria-label={t('text.font')}
            value={text.fontFamily}
            onChange={(e) => update({ fontFamily: e.target.value })}
            style={{ fontFamily: text.fontFamily }}
          >
            {FONTS.map((f) => (
              <option key={f} value={f} style={{ fontFamily: f }}>
                {f}
              </option>
            ))}
          </select>
          <select className="combo combo--size" aria-label={t('text.size')} value={text.fontSize} onChange={(e) => update({ fontSize: Number(e.target.value) })}>
            {SIZES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
        <div className="text-group__row">
          {toggle('bold', t('text.bold'), <b>B</b>, 'Ctrl+B')}
          {toggle('italic', t('text.italic'), <i style={{ fontFamily: 'Georgia, serif' }}>I</i>, 'Ctrl+I')}
          {toggle('underline', t('text.underline'), <u>U</u>, 'Ctrl+U')}
          {toggle('strikethrough', t('text.strikethrough'), <s>S</s>)}
          <span className="text-group__divider" />
          <button
            type="button"
            className={'rb-button rb-button--text-bg' + (text.background ? ' is-selected' : '')}
            aria-label={t('text.background')}
            aria-pressed={text.background}
            data-tooltip={t('text.background')}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => update({ background: !text.background })}
          >
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
              <rect x="2.5" y="3.5" width="15" height="13" rx="1" fill={text.background ? 'currentColor' : 'none'} fillOpacity="0.18" stroke="currentColor" />
              <path d="M7 13.5l3-7 3 7M8.2 11h3.6" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
      </div>
    </RibbonGroup>
  );
}
