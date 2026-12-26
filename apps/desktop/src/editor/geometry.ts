import type { Rect } from '@tinta/shared';

export interface Point {
  x: number;
  y: number;
}

export function normalizeRect(x1: number, y1: number, x2: number, y2: number): Rect {
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) };
}

export function rectContains(rect: Rect, x: number, y: number): boolean {
  return x >= rect.x && y >= rect.y && x <= rect.x + rect.width && y <= rect.y + rect.height;
}

export function clampRectTo(rect: Rect, width: number, height: number): Rect | null {
  const x1 = Math.max(0, Math.floor(rect.x));
  const y1 = Math.max(0, Math.floor(rect.y));
  const x2 = Math.min(width, Math.ceil(rect.x + rect.width));
  const y2 = Math.min(height, Math.ceil(rect.y + rect.height));
  if (x2 <= x1 || y2 <= y1) return null;
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

export function roundRect(rect: Rect): Rect {
  const x = Math.round(rect.x);
  const y = Math.round(rect.y);
  return { x, y, width: Math.max(1, Math.round(rect.x + rect.width) - x), height: Math.max(1, Math.round(rect.y + rect.height) - y) };
}

export function boundsOf(points: number[]): Rect {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    const x = points[i]!;
    const y = points[i + 1]!;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export type HandleId = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

export const HANDLES: readonly HandleId[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

/** Applies a handle drag (delta in document px) to a rect. Shift keeps the aspect ratio for corner handles. */
export function resizeRect(rect: Rect, handle: HandleId, dx: number, dy: number, keepAspect = false): Rect {
  let { x, y, width, height } = rect;
  if (handle.includes('e')) width += dx;
  if (handle.includes('s')) height += dy;
  if (handle.includes('w')) {
    x += dx;
    width -= dx;
  }
  if (handle.includes('n')) {
    y += dy;
    height -= dy;
  }
  if (keepAspect && handle.length === 2 && rect.width > 0 && rect.height > 0) {
    const ratio = rect.width / rect.height;
    if (Math.abs(width / ratio) > Math.abs(height)) {
      const h = width / ratio;
      if (handle.includes('n')) y += height - h;
      height = h;
    } else {
      const w = height * ratio;
      if (handle.includes('w')) x += width - w;
      width = w;
    }
  }
  if (width < 0) {
    x += width;
    width = -width;
  }
  if (height < 0) {
    y += height;
    height = -height;
  }
  return { x, y, width: Math.max(1, width), height: Math.max(1, height) };
}

/** Snaps (dx, dy) to horizontal, vertical or 45° for shift-constrained lines. */
export function snapAngle(dx: number, dy: number): Point {
  const angle = Math.atan2(dy, dx);
  const step = Math.PI / 4;
  const snapped = Math.round(angle / step) * step;
  const length = Math.hypot(dx, dy);
  return { x: Math.round(Math.cos(snapped) * length), y: Math.round(Math.sin(snapped) * length) };
}

export const ZOOM_STEPS = [0.125, 0.25, 0.5, 1, 2, 3, 4, 5, 6, 7, 8] as const;
export const MIN_ZOOM = 0.125;
export const MAX_ZOOM = 8;

export function nextZoom(current: number, direction: 1 | -1): number {
  if (direction > 0) return ZOOM_STEPS.find((z) => z > current + 1e-6) ?? MAX_ZOOM;
  for (let i = ZOOM_STEPS.length - 1; i >= 0; i--) if (ZOOM_STEPS[i]! < current - 1e-6) return ZOOM_STEPS[i]!;
  return MIN_ZOOM;
}
