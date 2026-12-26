import { useRef, useState } from 'react';
import { useT } from '../../i18n/runtime.js';
import { CUSTOM_COLOR_SLOTS } from '../../state/palette.js';
import { getApp, setApp } from '../../state/store.js';
import { Dialog } from '../../ui/Dialog.js';
import { hexToRgb, hsvToRgb, normalizeHex, rgbToHex, rgbToHsv, type Hsv } from './color.js';

function usePointerDrag(onMove: (x: number, y: number) => void) {
  const ref = useRef<HTMLDivElement>(null);
  const handle = (clientX: number, clientY: number) => {
    const r = ref.current!.getBoundingClientRect();
    onMove(Math.min(1, Math.max(0, (clientX - r.left) / r.width)), Math.min(1, Math.max(0, (clientY - r.top) / r.height)));
  };
  return {
    ref,
    onPointerDown: (e: React.PointerEvent) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      handle(e.clientX, e.clientY);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) handle(e.clientX, e.clientY);
    },
  };
}

export function EditColorsDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const state = getApp();
  const initial = state.activeSlot === 'primary' ? state.primary : state.secondary;
  const [hsv, setHsv] = useState<Hsv>(() => rgbToHsv(...hexToRgb(initial)));
  const [hexDraft, setHexDraft] = useState<string | null>(null);
  const rgb = hsvToRgb(hsv);
  const hex = rgbToHex(...rgb);

  const square = usePointerDrag((x, y) => {
    setHexDraft(null);
    setHsv((c) => ({ ...c, s: x, v: 1 - y }));
  });
  const hue = usePointerDrag((x) => {
    setHexDraft(null);
    setHsv((c) => ({ ...c, h: x * 359.9 }));
  });

  const setChannel = (i: 0 | 1 | 2, value: string) => {
    const n = Math.max(0, Math.min(255, Number(value) || 0));
    const next: [number, number, number] = [rgb[0], rgb[1], rgb[2]];
    next[i] = n;
    setHexDraft(null);
    setHsv(rgbToHsv(...next));
  };

  const apply = () => {
    const s = getApp();
    const custom = [...s.customColors];
    if (!custom.includes(hex)) {
      const empty = custom.indexOf(null);
      if (empty >= 0) custom[empty] = hex;
      else {
        custom.shift();
        custom.push(hex);
      }
    }
    setApp({ ...(s.activeSlot === 'primary' ? { primary: hex } : { secondary: hex }), customColors: custom.slice(0, CUSTOM_COLOR_SLOTS) });
    onClose();
  };

  return (
    <Dialog
      title={t('editColors.title')}
      onClose={onClose}
      width={380}
      onSubmit={apply}
      footer={
        <>
          <button type="submit" className="button button--accent">
            {t('dialog.ok')}
          </button>
          <button type="button" className="button" onClick={onClose}>
            {t('dialog.cancel')}
          </button>
        </>
      }
    >
      <div
        className="color-square"
        ref={square.ref}
        onPointerDown={square.onPointerDown}
        onPointerMove={square.onPointerMove}
        style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsv.h} 100% 50%))` }}
        role="presentation"
      >
        <span className="color-square__thumb" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: hex }} />
      </div>
      <div className="hue-slider" ref={hue.ref} onPointerDown={hue.onPointerDown} onPointerMove={hue.onPointerMove} role="presentation">
        <span className="hue-slider__thumb" style={{ left: `${(hsv.h / 360) * 100}%` }} />
      </div>
      <div className="color-fields">
        <span className="color-preview" style={{ background: hex }} />
        <label className="field">
          <span className="field__label">{t('editColors.hex')}</span>
          <input
            className="text-input"
            type="text"
            value={hexDraft ?? hex.toUpperCase()}
            maxLength={7}
            onChange={(e) => {
              setHexDraft(e.target.value);
              const parsed = normalizeHex(e.target.value);
              if (parsed) setHsv(rgbToHsv(...hexToRgb(parsed)));
            }}
            onBlur={() => setHexDraft(null)}
          />
        </label>
      </div>
      <div className="form-grid form-grid--three">
        {(['editColors.red', 'editColors.green', 'editColors.blue'] as const).map((key, i) => (
          <label key={key} className="field">
            <span className="field__label">{t(key)}</span>
            <input className="text-input" type="number" min={0} max={255} value={Math.round(rgb[i]!)} onChange={(e) => setChannel(i as 0 | 1 | 2, e.target.value)} />
          </label>
        ))}
      </div>
    </Dialog>
  );
}
