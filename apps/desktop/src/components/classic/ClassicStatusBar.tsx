import { useT } from '../../i18n/runtime.js';
import { setApp, useApp } from '../../state/store.js';
import { useEditor } from '../../ui/EditorContext.js';
import { MAX_ZOOM, MIN_ZOOM } from '../../editor/geometry.js';
import { zoomBy } from '../../editor/shortcuts.js';
import { StatusCanvasIcon, StatusPositionIcon, StatusSelectionIcon } from '../../ui/classic-icons.js';
import { ConnectionStatus } from '../collab/ConnectionStatus.js';

const LOG_RANGE = Math.log(MAX_ZOOM / MIN_ZOOM);

/** Windows 10 status bar: position, selection and canvas fields, then zoom percentage, -, slider, +. */
export function ClassicStatusBar() {
  const t = useT();
  const editor = useEditor();
  const pointer = useApp((s) => s.pointer);
  const selection = useApp((s) => s.selectionSize);
  const canvas = useApp((s) => s.canvasSize);
  const zoom = useApp((s) => s.zoom);
  const ratio = Math.log(zoom / MIN_ZOOM) / LOG_RANGE;
  return (
    <footer className="cl-status">
      <div className="cl-status__field" aria-label={t('status.position')}>
        <StatusPositionIcon />
        <span>{pointer ? `${pointer.x}, ${pointer.y}px` : ''}</span>
      </div>
      <div className="cl-status__field" aria-label={t('status.selection')}>
        <StatusSelectionIcon />
        <span>{selection ? `${selection.width} × ${selection.height}px` : ''}</span>
      </div>
      <div className="cl-status__field" aria-label={t('status.canvas')}>
        <StatusCanvasIcon />
        <span>{`${canvas.width} × ${canvas.height}px`}</span>
      </div>
      <div className="cl-status__spacer" />
      <ConnectionStatus />
      <div className="cl-status__zoom">
        <span className="cl-status__pct">{Math.round(zoom * 100)}%</span>
        <button type="button" className="cl-status__step" aria-label={t('view.zoomOut')} data-tooltip={t('view.zoomOut')} onClick={() => zoomBy(editor, -1)}>
          <svg width="9" height="9" viewBox="0 0 9 9" aria-hidden="true">
            <path d="M0 4.5h9" stroke="currentColor" strokeWidth="1.4" />
          </svg>
        </button>
        <input
          className="cl-status__slider"
          type="range"
          min={0}
          max={1000}
          aria-label={t('status.zoom')}
          aria-valuetext={`${Math.round(zoom * 100)}%`}
          value={Math.round(ratio * 1000)}
          onChange={(e) => {
            const scroller = editor.view.scroller;
            if (scroller) {
              const b = scroller.getBoundingClientRect();
              editor.view.anchorZoom(b.left + b.width / 2, b.top + b.height / 2);
            }
            let z = MIN_ZOOM * Math.exp((Number(e.target.value) / 1000) * LOG_RANGE);
            if (Math.abs(z - 1) < 0.04) z = 1;
            setApp({ zoom: Math.round(z * 1000) / 1000 });
          }}
        />
        <button type="button" className="cl-status__step" aria-label={t('view.zoomIn')} data-tooltip={t('view.zoomIn')} onClick={() => zoomBy(editor, 1)}>
          <svg width="9" height="9" viewBox="0 0 9 9" aria-hidden="true">
            <path d="M0 4.5h9M4.5 0v9" stroke="currentColor" strokeWidth="1.4" />
          </svg>
        </button>
      </div>
    </footer>
  );
}
