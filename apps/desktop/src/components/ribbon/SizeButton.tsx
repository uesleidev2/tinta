import { useRef, useState } from 'react';
import { useT } from '../../i18n/runtime.js';
import { getApp, setApp, sizeKeyFor, useApp } from '../../state/store.js';
import { Flyout } from '../../ui/Flyout.js';
import { SizeLargeIcon } from '../../ui/icons.js';

export const SIZE_PRESETS: Record<'pencil' | 'brush' | 'eraser' | 'shape', number[]> = {
  pencil: [1, 2, 3, 4],
  brush: [1, 3, 5, 8, 12, 20],
  eraser: [4, 6, 8, 10, 16, 24],
  shape: [1, 3, 5, 8],
};

export function SizeButton() {
  const t = useT();
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const tool = useApp((s) => s.tool);
  const sizes = useApp((s) => s.sizes);
  const key = sizeKeyFor(tool);
  const current = sizes[key];

  return (
    <>
      <button
        ref={ref}
        type="button"
        className={'rb-button rb-button--size' + (open ? ' is-open' : '')}
        aria-label={t('shape.size')}
        aria-haspopup="menu"
        aria-expanded={open}
        data-tooltip={t('shape.size')}
        onClick={() => setOpen((o) => !o)}
      >
        <SizeLargeIcon />
      </button>
      <Flyout anchor={ref.current} open={open} onClose={() => setOpen(false)} ignore={[ref.current]} className="menu size-menu" role="menu" label={t('shape.size')}>
        {SIZE_PRESETS[key].map((size) => (
          <button
            key={size}
            type="button"
            role="menuitemradio"
            aria-checked={current === size}
            className={'menu__item size-menu__item' + (current === size ? ' is-selected' : '')}
            onClick={() => {
              setApp({ sizes: { ...getApp().sizes, [key]: size } });
              setOpen(false);
            }}
          >
            <span className="size-menu__label">{size}px</span>
            <span className="size-menu__line" style={{ height: Math.min(size, 16) }} />
          </button>
        ))}
      </Flyout>
    </>
  );
}
