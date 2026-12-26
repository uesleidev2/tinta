import { useT } from '../../i18n/runtime.js';
import { CUSTOM_COLOR_SLOTS, PALETTE } from '../../state/palette.js';
import { setApp, useApp, type ColorSlot } from '../../state/store.js';
import { EditColorsIcon } from '../../ui/icons.js';
import { RibbonGroup } from './parts.js';

export function ColorsGroup() {
  const t = useT();
  const primary = useApp((s) => s.primary);
  const secondary = useApp((s) => s.secondary);
  const active = useApp((s) => s.activeSlot);
  const custom = useApp((s) => s.customColors);

  const choose = (color: string, slot: ColorSlot = active) => {
    setApp(slot === 'primary' ? { primary: color } : { secondary: color });
  };

  const swatch = (color: string, label: string, key: string) => (
    <button
      key={key}
      type="button"
      className="swatch"
      aria-label={label}
      data-tooltip={label}
      onClick={() => choose(color)}
      onContextMenu={(e) => {
        e.preventDefault();
        choose(color, 'secondary');
      }}
    >
      <span className="swatch__dot" style={{ background: color }} />
    </button>
  );

  const slots = Array.from({ length: CUSTOM_COLOR_SLOTS }, (_, i) => custom[i] ?? null);

  return (
    <RibbonGroup label={t('group.colors')} className="ribbon-group--colors">
      <div className="color-slots" role="radiogroup" aria-label={t('group.colors')}>
        {(['primary', 'secondary'] as const).map((slot) => {
          const color = slot === 'primary' ? primary : secondary;
          const label = `${t(slot === 'primary' ? 'color.primary' : 'color.secondary')}: ${color.toUpperCase()}`;
          return (
            <button
              key={slot}
              type="button"
              role="radio"
              aria-checked={active === slot}
              className={'color-slot' + (active === slot ? ' is-active' : '')}
              aria-label={label}
              data-tooltip={label}
              onClick={() => setApp({ activeSlot: slot })}
            >
              <span className="color-slot__dot" style={{ background: color }} />
            </button>
          );
        })}
      </div>
      <div className="palette" role="list">
        {PALETTE.map((p) => swatch(p.color, t(p.name), p.color))}
        {slots.map((color, i) =>
          color ? (
            swatch(color, `${t('color.custom')} ${color.toUpperCase()}`, 'c' + i)
          ) : (
            <span key={'e' + i} className="swatch swatch--empty" aria-label={t('color.emptySlot')} role="listitem">
              <span className="swatch__dot" />
            </span>
          ),
        )}
      </div>
      <button
        type="button"
        className="rb-button rb-button--edit-colors"
        aria-label={t('color.edit')}
        data-tooltip={t('color.edit')}
        onClick={() => setApp({ dialog: { type: 'edit-colors' } })}
      >
        <EditColorsIcon />
      </button>
    </RibbonGroup>
  );
}
