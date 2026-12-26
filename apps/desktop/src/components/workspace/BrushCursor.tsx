import { useEffect, useRef, type RefObject } from 'react';
import { getApp, sizeKeyFor, useApp } from '../../state/store.js';

/** Outline showing the brush/eraser footprint under the pointer, like Paint. */
export function BrushCursor({ frame }: { frame: RefObject<HTMLDivElement | null> }) {
  const ref = useRef<HTMLDivElement>(null);
  const tool = useApp((s) => s.tool);
  const active = tool === 'brush' || tool === 'eraser';

  useEffect(() => {
    const host = frame.current;
    const el = ref.current;
    if (!host || !el || !active) return;
    const update = (e: PointerEvent) => {
      const state = getApp();
      const size = Math.max(1, state.sizes[sizeKeyFor(state.tool)] * state.zoom);
      const r = host.getBoundingClientRect();
      el.style.width = `${size}px`;
      el.style.height = `${size}px`;
      el.style.transform = `translate(${e.clientX - r.left - size / 2}px, ${e.clientY - r.top - size / 2}px)`;
      el.style.display = '';
    };
    const hide = () => {
      el.style.display = 'none';
    };
    host.addEventListener('pointermove', update);
    host.addEventListener('pointerleave', hide);
    hide();
    return () => {
      host.removeEventListener('pointermove', update);
      host.removeEventListener('pointerleave', hide);
    };
  }, [frame, active]);

  if (!active) return null;
  return <div ref={ref} className={'brush-cursor' + (tool === 'eraser' ? ' brush-cursor--square' : '')} />;
}
