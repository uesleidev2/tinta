import { useRef, useState } from 'react';
import { useT } from '../i18n/runtime.js';
import { setApp, useApp } from '../state/store.js';
import { useEditor } from '../ui/EditorContext.js';
import { Flyout } from '../ui/Flyout.js';
import { CanvasSizeIcon, ChevronDownIcon, FitIcon, PointerIcon, SelectionSizeIcon, ZoomInIcon, ZoomOutIcon } from '../ui/icons.js';
import { MAX_ZOOM, MIN_ZOOM, ZOOM_STEPS } from '../editor/geometry.js';
import { zoomBy } from '../editor/shortcuts.js';
import { ConnectionStatus } from './collab/ConnectionStatus.js';

const LOG_RANGE = Math.log(MAX_ZOOM / MIN_ZOOM);
const zoomToRatio = (z: number) => Math.log(z / MIN_ZOOM) / LOG_RANGE;
const ratioToZoom = (r: number) => MIN_ZOOM * Math.exp(r * LOG_RANGE);
const pct = (z: number) => `${Math.round(z * 1000) / 10}%`;

function ZoomSlider() {
  const zoom = useApp((s) => s.zoom);
  const t = useT();
  const editor = useEditor();
  const track = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState(false);
  const ratio = zoomToRatio(zoom);
  const set = (clientX: number) => {
    const r = track.current!.getBoundingClientRect();
    const v = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    let z = ratioToZoom(v);
    const snap = ZOOM_STEPS.find((s) => Math.abs(zoomToRatio(s) - v) < 0.015);
    if (snap) z = snap;
    const scroller = editor.view.scroller;
    if (scroller) {
      const b = scroller.getBoundingClientRect();
      editor.view.anchorZoom(b.left + b.width / 2, b.top + b.height / 2);
    }
    setApp({ zoom: Math.round(z * 1000) / 1000 });
  };
  return (
    <div
      className="hslider"
      role="slider"
      tabIndex={0}
      aria-label={t('status.zoom')}
      aria-valuemin={MIN_ZOOM * 100}
      aria-valuemax={MAX_ZOOM * 100}
      aria-valuenow={Math.round(zoom * 100)}
      aria-valuetext={pct(zoom)}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrag(true);
        set(e.clientX);
      }}
      onPointerMove={(e) => drag && set(e.clientX)}
      onPointerUp={() => setDrag(false)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') zoomBy(editor, 1);
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') zoomBy(editor, -1);
        else return;
        e.preventDefault();
      }}
    >
      <div ref={track} className="hslider__track">
        <div className="hslider__fill" style={{ width: `${ratio * 100}%` }} />
        <div className="hslider__thumb" style={{ left: `${ratio * 100}%` }} />
      </div>
    </div>
  );
}

function ZoomCombo() {
  const t = useT();
  const zoom = useApp((s) => s.zoom);
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button ref={ref} type="button" className="zoom-combo" aria-label={t('status.zoom')} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span>{pct(zoom)}</span>
        <ChevronDownIcon size={14} />
      </button>
      <Flyout anchor={ref.current} open={open} onClose={() => setOpen(false)} placement="top-start" ignore={[ref.current]} className="menu zoom-menu" role="listbox">
        {[...ZOOM_STEPS].reverse().map((z) => (
          <button
            key={z}
            type="button"
            role="option"
            aria-selected={Math.abs(z - zoom) < 1e-6}
            className={'menu__item' + (Math.abs(z - zoom) < 1e-6 ? ' is-selected' : '')}
            onClick={() => {
              setApp({ zoom: z });
              setOpen(false);
            }}
          >
            {pct(z)}
          </button>
        ))}
        <div className="menu__separator" />
        <button
          type="button"
          className="menu__item"
          onClick={() => {
            window.dispatchEvent(new Event('tinta:fit'));
            setOpen(false);
          }}
        >
          {t('view.fit')}
        </button>
      </Flyout>
    </>
  );
}

/** The pointer position on its own, so following the mouse re-renders only this text. */
export function PointerPosition() {
  const pointer = useApp((s) => s.pointer);
  return <span>{pointer ? `${pointer.x}, ${pointer.y}px` : ''}</span>;
}

export function StatusBar() {
  const t = useT();
  const editor = useEditor();
  const selection = useApp((s) => s.selectionSize);
  const canvas = useApp((s) => s.canvasSize);
  return (
    <footer className="status-bar">
      <div className="status-bar__item status-bar__item--pos" aria-label={t('status.position')}>
        <PointerIcon size={16} />
        <PointerPosition />
      </div>
      <div className="status-bar__item status-bar__item--sel" aria-label={t('status.selection')}>
        <SelectionSizeIcon size={16} />
        <span>{selection ? `${selection.width} × ${selection.height}px` : ''}</span>
      </div>
      <div className="status-bar__item" aria-label={t('status.canvas')}>
        <CanvasSizeIcon size={16} />
        <span>{`${canvas.width} × ${canvas.height}px`}</span>
      </div>
      <div className="status-bar__spacer" />
      <ConnectionStatus />
      <button type="button" className="icon-button icon-button--status" aria-label={t('status.fit')} data-tooltip={t('status.fit')} onClick={() => window.dispatchEvent(new Event('tinta:fit'))}>
        <FitIcon />
      </button>
      <ZoomCombo />
      <button type="button" className="icon-button icon-button--status" aria-label={t('view.zoomOut')} data-tooltip={t('view.zoomOut')} onClick={() => zoomBy(editor, -1)}>
        <ZoomOutIcon />
      </button>
      <ZoomSlider />
      <button type="button" className="icon-button icon-button--status" aria-label={t('view.zoomIn')} data-tooltip={t('view.zoomIn')} onClick={() => zoomBy(editor, 1)}>
        <ZoomInIcon />
      </button>
    </footer>
  );
}
