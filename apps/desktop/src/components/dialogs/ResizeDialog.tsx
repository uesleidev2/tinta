import { useState } from 'react';
import { isValidCanvasSize } from '@tinta/shared';
import { useT } from '../../i18n/runtime.js';
import { getApp } from '../../state/store.js';
import { useEditor } from '../../ui/EditorContext.js';
import { Dialog } from '../../ui/Dialog.js';

export function ResizeDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const editor = useEditor();
  const size = getApp().canvasSize;
  const [unit, setUnit] = useState<'percent' | 'pixels'>('percent');
  const [h, setH] = useState('100');
  const [v, setV] = useState('100');
  const [keep, setKeep] = useState(true);
  const [skewX, setSkewX] = useState('0');
  const [skewY, setSkewY] = useState('0');

  const target = () => {
    const hn = Number(h);
    const vn = Number(v);
    return unit === 'percent'
      ? { width: Math.round((size.width * hn) / 100), height: Math.round((size.height * vn) / 100) }
      : { width: Math.round(hn), height: Math.round(vn) };
  };

  const setHorizontal = (value: string) => {
    setH(value);
    if (!keep) return;
    const n = Number(value);
    if (!Number.isFinite(n)) return;
    setV(unit === 'percent' ? value : String(Math.round((n * size.height) / size.width)));
  };
  const setVertical = (value: string) => {
    setV(value);
    if (!keep) return;
    const n = Number(value);
    if (!Number.isFinite(n)) return;
    setH(unit === 'percent' ? value : String(Math.round((n * size.width) / size.height)));
  };
  const switchUnit = (next: 'percent' | 'pixels') => {
    if (next === unit) return;
    const cur = target();
    setUnit(next);
    if (next === 'pixels') {
      setH(String(cur.width));
      setV(String(cur.height));
    } else {
      setH(String(Math.round((cur.width / size.width) * 100)));
      setV(String(Math.round((cur.height / size.height) * 100)));
    }
  };

  const { width, height } = target();
  const sx = Number(skewX);
  const sy = Number(skewY);
  const valid = isValidCanvasSize(width, height) && Math.abs(sx) < 89 && Math.abs(sy) < 89;

  return (
    <Dialog
      title={t('resize.title')}
      onClose={onClose}
      width={400}
      onSubmit={() => {
        if (!valid) return;
        editor.scaleCanvas(width, height, sx, sy);
        onClose();
      }}
      footer={
        <>
          <button type="submit" className="button button--accent" disabled={!valid}>
            {t('dialog.ok')}
          </button>
          <button type="button" className="button" onClick={onClose}>
            {t('dialog.cancel')}
          </button>
        </>
      }
    >
      <fieldset className="fieldset">
        <legend className="fieldset__legend">{t('resize.resize')}</legend>
        <div className="segmented" role="radiogroup" aria-label={t('resize.by')}>
          <button type="button" role="radio" aria-checked={unit === 'percent'} className={unit === 'percent' ? 'is-selected' : ''} onClick={() => switchUnit('percent')}>
            {t('resize.percentage')}
          </button>
          <button type="button" role="radio" aria-checked={unit === 'pixels'} className={unit === 'pixels' ? 'is-selected' : ''} onClick={() => switchUnit('pixels')}>
            {t('resize.pixels')}
          </button>
        </div>
        <div className="form-grid">
          <label className="field">
            <span className="field__label">{t('resize.horizontal')}</span>
            <input className="text-input" type="number" min={1} value={h} onChange={(e) => setHorizontal(e.target.value)} />
          </label>
          <label className="field">
            <span className="field__label">{t('resize.vertical')}</span>
            <input className="text-input" type="number" min={1} value={v} onChange={(e) => setVertical(e.target.value)} />
          </label>
        </div>
        <label className="checkbox">
          <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
          <span>{t('resize.aspect')}</span>
        </label>
      </fieldset>
      <fieldset className="fieldset">
        <legend className="fieldset__legend">{t('resize.skew')}</legend>
        <div className="form-grid">
          <label className="field">
            <span className="field__label">{t('resize.horizontal')}</span>
            <input className="text-input" type="number" min={-88} max={88} value={skewX} onChange={(e) => setSkewX(e.target.value)} />
          </label>
          <label className="field">
            <span className="field__label">{t('resize.vertical')}</span>
            <input className="text-input" type="number" min={-88} max={88} value={skewY} onChange={(e) => setSkewY(e.target.value)} />
          </label>
        </div>
      </fieldset>
      <p className="dialog__hint">
        {width} × {height}px
      </p>
    </Dialog>
  );
}
