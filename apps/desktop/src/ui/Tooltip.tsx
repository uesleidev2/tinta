import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const DELAY_MS = 700;

/**
 * One tooltip for the whole app, driven by data-tooltip attributes (and aria-label as a fallback for icon buttons
 * that opt in with data-tooltip=""), so individual buttons stay simple.
 */
export function TooltipHost() {
  const [tip, setTip] = useState<{ text: string; x: number; y: number; below: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const current = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const hide = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      current.current = null;
      setTip(null);
    };
    const onOver = (e: PointerEvent) => {
      const el = (e.target as HTMLElement).closest?.('[data-tooltip]') as HTMLElement | null;
      if (el === current.current) return;
      hide();
      if (!el) return;
      current.current = el;
      timer.current = setTimeout(() => {
        const text = el.dataset.tooltip || el.getAttribute('aria-label') || '';
        if (!text || !el.isConnected) return;
        const r = el.getBoundingClientRect();
        const below = r.bottom + 40 < innerHeight;
        setTip({ text, x: r.left + r.width / 2, y: below ? r.bottom + 6 : r.top - 6, below });
      }, DELAY_MS);
    };
    document.addEventListener('pointerover', onOver);
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('keydown', hide, true);
    window.addEventListener('blur', hide);
    return () => {
      document.removeEventListener('pointerover', onOver);
      document.removeEventListener('pointerdown', hide, true);
      document.removeEventListener('keydown', hide, true);
      window.removeEventListener('blur', hide);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  if (!tip) return null;
  return createPortal(
    <div className={'tooltip' + (tip.below ? '' : ' tooltip--above')} role="tooltip" style={{ left: tip.x, top: tip.y }}>
      {tip.text}
    </div>,
    document.body,
  );
}
