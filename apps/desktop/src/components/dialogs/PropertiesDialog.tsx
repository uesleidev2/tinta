import { useState } from 'react';
import { DEFAULT_CANVAS_HEIGHT, DEFAULT_CANVAS_WIDTH, isValidCanvasSize, MAX_CANVAS_DIMENSION } from '@tinta/shared';
import { useT } from '../../i18n/runtime.js';
import { getApp } from '../../state/store.js';
import { useEditor } from '../../ui/EditorContext.js';
import { Dialog } from '../../ui/Dialog.js';

export function PropertiesDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const editor = useEditor();
  const size = getApp().canvasSize;
  const [width, setWidth] = useState(String(size.width));
  const [height, setHeight] = useState(String(size.height));
  const w = Number(width);
  const h = Number(height);
  const valid = isValidCanvasSize(w, h);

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
      <div className="form-grid">
        <label className="field">
          <span className="field__label">{t('props.width')}</span>
          <input className="text-input" type="number" min={1} max={MAX_CANVAS_DIMENSION} value={width} onChange={(e) => setWidth(e.target.value)} />
        </label>
        <label className="field">
          <span className="field__label">{t('props.height')}</span>
          <input className="text-input" type="number" min={1} max={MAX_CANVAS_DIMENSION} value={height} onChange={(e) => setHeight(e.target.value)} />
        </label>
      </div>
      <p className="dialog__hint">{t('props.units')}: {t('props.pixels')}</p>
      <button
        type="button"
        className="button button--subtle"
        onClick={() => {
          setWidth(String(DEFAULT_CANVAS_WIDTH));
          setHeight(String(DEFAULT_CANVAS_HEIGHT));
        }}
      >
        {t('props.restore')}
      </button>
    </Dialog>
  );
}
