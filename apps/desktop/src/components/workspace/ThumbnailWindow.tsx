import { useEffect, useRef, type RefObject } from 'react';
import { useT } from '../../i18n/runtime.js';
import { getApp, setApp, useApp } from '../../state/store.js';
import { useEditor } from '../../ui/EditorContext.js';
import { CloseIcon } from '../../ui/icons.js';

const MAX_W = 200;
const MAX_H = 150;

/** Paint's Thumbnail window: the whole picture with the visible part outlined; click or drag to scroll there. */
export function ThumbnailWindow({ scroller, frame }: { scroller: RefObject<HTMLDivElement | null>; frame: RefObject<HTMLDivElement | null> }) {
  const editor = useEditor();
  const t = useT();
  const picture = useRef<HTMLCanvasElement>(null);
  const view = useRef<HTMLDivElement>(null);
  const version = useApp((s) => s.pixelsVersion);
  const layers = useApp((s) => s.layers);
  const size = useApp((s) => s.canvasSize);
  const zoom = useApp((s) => s.zoom);
  const scale = Math.min(MAX_W / Math.max(1, size.width), MAX_H / Math.max(1, size.height), 1);
  const w = Math.max(1, Math.round(size.width * scale));
  const h = Math.max(1, Math.round(size.height * scale));

  const lastDraw = useRef(0);
  useEffect(() => {
    const timer = setTimeout(
      () => {
        const ctx = picture.current?.getContext('2d');
        if (!ctx || !picture.current) return;
        lastDraw.current = performance.now();
        ctx.clearRect(0, 0, picture.current.width, picture.current.height);
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(editor.doc.surface, 0, 0, picture.current.width, picture.current.height);
      },
      Math.max(16, 300 - (performance.now() - lastDraw.current)),
    );
    return () => clearTimeout(timer);
  }, [editor, version, layers, w, h]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const place = () => {
      const box = frame.current?.getBoundingClientRect();
      const port = el.getBoundingClientRect();
      const rect = view.current;
      if (!box || !rect) return;
      const z = getApp().zoom;
      const k = scale / z;
      const x0 = Math.max(0, (port.left - box.left) * k);
      const y0 = Math.max(0, (port.top - box.top) * k);
      const x1 = Math.min(w, (port.right - box.left) * k);
      const y1 = Math.min(h, (port.bottom - box.top) * k);
      const full = x0 <= 0 && y0 <= 0 && x1 >= w && y1 >= h;
      rect.style.display = full || x1 <= x0 || y1 <= y0 ? 'none' : 'block';
      rect.style.transform = `translate(${x0}px, ${y0}px)`;
      rect.style.width = `${x1 - x0}px`;
      rect.style.height = `${y1 - y0}px`;
    };
    place();
    el.addEventListener('scroll', place, { passive: true });
    const observer = new ResizeObserver(place);
    observer.observe(el);
    return () => {
      el.removeEventListener('scroll', place);
      observer.disconnect();
    };
  }, [scroller, frame, scale, w, h, zoom]);

  const scrollTo = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const el = scroller.current;
    const box = frame.current?.getBoundingClientRect();
    if (!el || !box) return;
    const r = e.currentTarget.getBoundingClientRect();
    const z = getApp().zoom;
    const port = el.getBoundingClientRect();
    const targetX = ((e.clientX - r.left) / scale) * z;
    const targetY = ((e.clientY - r.top) / scale) * z;
    el.scrollLeft += box.left + targetX - (port.left + port.width / 2);
    el.scrollTop += box.top + targetY - (port.top + port.height / 2);
  };

  return (
    <section className="thumbnail-window" aria-label={t('view.thumbnail')}>
      <header className="thumbnail-window__title">
        <span>{t('view.thumbnail')}</span>
        <button type="button" className="thumbnail-window__close" aria-label={t('dialog.close')} onClick={() => setApp({ showThumbnail: false })}>
          <CloseIcon size={12} />
        </button>
      </header>
      <div className="thumbnail-window__body">
        <div className="thumbnail-window__picture" style={{ width: w, height: h }}>
          <canvas
            ref={picture}
            width={w * 2}
            height={h * 2}
            style={{ width: w, height: h }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              scrollTo(e);
            }}
            onPointerMove={(e) => {
              if (e.buttons & 1) scrollTo(e);
            }}
          />
          <div ref={view} className="thumbnail-window__view" />
        </div>
      </div>
    </section>
  );
}
