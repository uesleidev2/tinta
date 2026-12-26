import { useState } from 'react';
import { DEFAULT_CANVAS_HEIGHT, DEFAULT_CANVAS_WIDTH, isValidCanvasSize, MAX_CANVAS_DIMENSION } from '@tinta/shared';
import { useT } from '../../i18n/runtime.js';
import { getApp } from '../../state/store.js';
import { useEditor } from '../../ui/EditorContext.js';
import { Dialog } from '../../ui/Dialog.js';

type Unit = 'in' | 'cm' | 'px';

/** Paint's pictures are 96 dots per inch. */
const DPI = 96;
const PER_UNIT: Record<Unit, number> = { in: DPI, cm: DPI / 2.54, px: 1 };

function toUnit(px: number, unit: Unit): string {
  return unit === 'px' ? String(px) : String(Math.round((px / PER_UNIT[unit]) * 100) / 100);
}

function toPixels(value: string, unit: Unit): number {
  const n = Number(value.replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * PER_UNIT[unit]) : NaN;
}

function formatBytes(bytes: number, locale: string): string {
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: i === 0 ? 0 : 1 }).format(value)} ${units[i]}`;
}

export function PropertiesDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const editor = useEditor();
  const { canvasSize: size, fileInfo, language } = getApp();
  const [unit, setUnit] = useState<Unit>('px');
  const [width, setWidth] = useState(String(size.width));
  const [height, setHeight] = useState(String(size.height));
  const w = toPixels(width, unit);
  const h = toPixels(height, unit);
  const valid = isValidCanvasSize(w, h);
  const locale = language === 'pt' ? 'pt-BR' : 'en-US';
  const max = unit === 'px' ? MAX_CANVAS_DIMENSION : Number(toUnit(MAX_CANVAS_DIMENSION, unit));

  const changeUnit = (next: Unit) => {
    const pw = toPixels(width, unit);
    const ph = toPixels(height, unit);
    if (Number.isFinite(pw)) setWidth(toUnit(pw, next));
    if (Number.isFinite(ph)) setHeight(toUnit(ph, next));
    setUnit(next);
  };

  return (
    <Dialog
      title={t('props.title')}
      onClose={onClose}
      onSubmit={() => {
        if (!valid) return;
        editor.resizeCanvas(w, h);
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
      <fieldset className="props-attributes">
        <legend>{t('props.attributes')}</legend>
        <dl>
          <dt>{t('props.lastSaved')}</dt>
          <dd>{fileInfo?.saved ? new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' }).format(fileInfo.saved) : t('props.notAvailable')}</dd>
          <dt>{t('props.sizeOnDisk')}</dt>
          <dd>{fileInfo ? formatBytes(fileInfo.size, locale) : t('props.notAvailable')}</dd>
          <dt>{t('props.resolution')}</dt>
          <dd>{t('props.dpi', { dpi: DPI })}</dd>
        </dl>
      </fieldset>
      <fieldset className="props-units" role="radiogroup" aria-label={t('props.units')}>
        <legend>{t('props.units')}</legend>
        {(['in', 'cm', 'px'] as const).map((u) => (
          <label key={u} className="radio">
            <input type="radio" name="props-unit" checked={unit === u} onChange={() => changeUnit(u)} />
            <span>{t(u === 'in' ? 'props.inches' : u === 'cm' ? 'props.centimeters' : 'props.pixels')}</span>
          </label>
        ))}
      </fieldset>
      <div className="form-grid">
        <label className="field">
          <span className="field__label">{t('props.width')}</span>
          <input className="text-input" type="number" min={unit === 'px' ? 1 : 0.01} step={unit === 'px' ? 1 : 0.01} max={max} value={width} onChange={(e) => setWidth(e.target.value)} />
        </label>
        <label className="field">
          <span className="field__label">{t('props.height')}</span>
          <input className="text-input" type="number" min={unit === 'px' ? 1 : 0.01} step={unit === 'px' ? 1 : 0.01} max={max} value={height} onChange={(e) => setHeight(e.target.value)} />
        </label>
      </div>
      <button
        type="button"
        className="button button--subtle"
        onClick={() => {
          setWidth(toUnit(DEFAULT_CANVAS_WIDTH, unit));
          setHeight(toUnit(DEFAULT_CANVAS_HEIGHT, unit));
        }}
      >
        {t('props.restore')}
      </button>
    </Dialog>
  );
}
