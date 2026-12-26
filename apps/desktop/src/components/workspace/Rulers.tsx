import { useEffect, useRef, type RefObject } from 'react';
import { getApp, useApp } from '../../state/store.js';

export const RULER_SIZE = 20;
const STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000];

/** Image-pixel distance between labelled ticks so labels stay at least ~60px apart on screen. */
function majorStep(zoom: number): number {
  return STEPS.find((step) => step * zoom >= 60) ?? STEPS[STEPS.length - 1]!;
}

function cssVar(el: Element, name: string, fallback: string): string {
  return getComputedStyle(el).getPropertyValue(name).trim() || fallback;
}

/** Paint's rulers (Ctrl+R): pixel scales along the top and left of the workspace that follow zoom and scrolling. */
export function Rulers({ scroller, frame }: { scroller: RefObject<HTMLDivElement | null>; frame: RefObject<HTMLDivElement | null> }) {
  const top = useRef<HTMLCanvasElement>(null);
  const left = useRef<HTMLCanvasElement>(null);
  const zoom = useApp((s) => s.zoom);
  const pointer = useApp((s) => s.pointer);
  const size = useApp((s) => s.canvasSize);
  const theme = useApp((s) => s.uiStyle);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let raf = 0;
    const draw = () => {
      raf = 0;
      const box = frame.current?.getBoundingClientRect();
      for (const [canvas, horizontal] of [
        [top.current, true],
        [left.current, false],
      ] as const) {
        if (!canvas || !box) continue;
        const rect = canvas.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        const length = horizontal ? rect.width : rect.height;
        canvas.width = Math.max(1, Math.round(rect.width * dpr));
        canvas.height = Math.max(1, Math.round(rect.height * dpr));
        const ctx = canvas.getContext('2d');
        if (!ctx) continue;
        const z = getApp().zoom;
        const origin = horizontal ? box.left - rect.left : box.top - rect.top;
        const extent = (horizontal ? getApp().canvasSize.width : getApp().canvasSize.height) * z;
        const text = cssVar(canvas, '--text-secondary', '#5a5a5a');
        const line = cssVar(canvas, '--ruler-tick', text);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, rect.width, rect.height);
        ctx.fillStyle = cssVar(canvas, '--ruler-canvas', 'rgba(255,255,255,0.9)');
        if (horizontal) ctx.fillRect(Math.max(0, origin), 0, Math.min(length, origin + extent) - Math.max(0, origin), RULER_SIZE);
        else ctx.fillRect(0, Math.max(0, origin), RULER_SIZE, Math.min(length, origin + extent) - Math.max(0, origin));
        const major = majorStep(z);
        const minor = major / (major % 5 === 0 ? 5 : 2);
        const first = Math.floor(-origin / z / minor) * minor;
        ctx.strokeStyle = line;
        ctx.fillStyle = text;
        ctx.font = '10px ' + cssVar(canvas, '--font', 'Segoe UI, sans-serif');
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let v = first; origin + v * z <= length; v += minor) {
          const at = Math.round(origin + v * z) + 0.5;
          const isMajor = Math.abs(v % major) < 1e-6;
          const tick = isMajor ? RULER_SIZE : RULER_SIZE / 3;
          if (horizontal) {
            ctx.moveTo(at, RULER_SIZE - tick);
            ctx.lineTo(at, RULER_SIZE);
          } else {
            ctx.moveTo(RULER_SIZE - tick, at);
            ctx.lineTo(RULER_SIZE, at);
          }
          if (isMajor) {
            const label = String(Math.round(v));
            if (horizontal) ctx.fillText(label, at + 3, 10);
            else {
              ctx.save();
              ctx.translate(10, at + 3);
              ctx.rotate(Math.PI / 2);
              ctx.fillText(label, 0, 0);
              ctx.restore();
            }
          }
        }
        ctx.stroke();
        const p = getApp().pointer;
        if (p) {
          const at = Math.round(origin + (horizontal ? p.x : p.y) * z) + 0.5;
          ctx.strokeStyle = cssVar(canvas, '--accent', '#0067c0');
          ctx.beginPath();
          if (horizontal) {
            ctx.moveTo(at, 0);
            ctx.lineTo(at, RULER_SIZE);
          } else {
            ctx.moveTo(0, at);
            ctx.lineTo(RULER_SIZE, at);
          }
          ctx.stroke();
        }
      }
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(draw);
    };
    schedule();
    el.addEventListener('scroll', schedule, { passive: true });
    const observer = new ResizeObserver(schedule);
    observer.observe(el);
    return () => {
      el.removeEventListener('scroll', schedule);
      observer.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [scroller, frame, zoom, pointer, size, theme]);

  return (
    <>
      <div className="rulers__corner" aria-hidden="true" />
      <canvas ref={top} className="rulers__top" aria-hidden="true" />
      <canvas ref={left} className="rulers__left" aria-hidden="true" />
    </>
  );
}
