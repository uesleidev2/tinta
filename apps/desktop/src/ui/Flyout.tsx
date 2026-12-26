import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export type Placement = 'bottom-start' | 'bottom-end' | 'bottom' | 'right-start' | 'top-start';

interface FlyoutProps {
  anchor: HTMLElement | null;
  open: boolean;
  onClose: () => void;
  placement?: Placement;
  offset?: number;
  className?: string;
  children: ReactNode;
  /** Elements whose clicks should not close the flyout (e.g. the anchor that toggles it). */
  ignore?: Array<HTMLElement | null>;
  role?: string;
  label?: string;
}

const MARGIN = 6;

/** Light-dismiss popup positioned against an anchor, kept inside the viewport. */
export function Flyout({ anchor, open, onClose, placement = 'bottom-start', offset = 4, className, children, ignore = [], role, label }: FlyoutProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    if (!open || !anchor || !ref.current) {
      setPos(null);
      return;
    }
    const a = anchor.getBoundingClientRect();
    const f = ref.current.getBoundingClientRect();
    let left: number;
    let top: number;
    switch (placement) {
      case 'bottom-end':
        left = a.right - f.width;
        top = a.bottom + offset;
        break;
      case 'bottom':
        left = a.left + a.width / 2 - f.width / 2;
        top = a.bottom + offset;
        break;
      case 'right-start':
        left = a.right + offset;
        top = a.top - 4;
        if (left + f.width > innerWidth - MARGIN) left = a.left - f.width - offset;
        break;
      case 'top-start':
        left = a.left;
        top = a.top - f.height - offset;
        break;
      default:
        left = a.left;
        top = a.bottom + offset;
    }
    if (top + f.height > innerHeight - MARGIN && placement.startsWith('bottom')) top = Math.max(MARGIN, a.top - f.height - offset);
    left = Math.min(Math.max(MARGIN, left), innerWidth - f.width - MARGIN);
    top = Math.min(Math.max(MARGIN, top), innerHeight - f.height - MARGIN);
    setPos({ left, top });
  }, [open, anchor, placement, offset]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      const target = e.target as Node;
      if (ref.current?.contains(target)) return;
      if (ignore.some((el) => el?.contains(target))) return;
      if ((target as HTMLElement).closest?.('[data-flyout-child]')) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        anchor?.focus();
      }
    };
    const onResize = () => onClose();
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onResize);
    window.addEventListener('blur', onResize);
    return () => {
      window.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('blur', onResize);
    };
  }, [open, onClose, anchor, ignore]);

  if (!open) return null;
  return createPortal(
    <div
      ref={ref}
      className={'flyout' + (className ? ' ' + className : '')}
      role={role}
      aria-label={label}
      data-flyout-child=""
      style={pos ? { left: pos.left, top: pos.top } : { left: -9999, top: -9999 }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {children}
    </div>,
    document.body,
  );
}
