/** Growable flat [x, y, ...] buffer reused across renders to avoid per-point allocation. */
export class PointBuffer {
  data: Float64Array;
  count = 0;

  constructor(capacity = 256) {
    this.data = new Float64Array(capacity * 2);
  }

  reset(): void {
    this.count = 0;
  }

  push(x: number, y: number): void {
    const i = this.count * 2;
    if (i + 2 > this.data.length) {
      const next = new Float64Array(this.data.length * 2);
      next.set(this.data);
      this.data = next;
    }
    this.data[i] = x;
    this.data[i + 1] = y;
    this.count++;
  }

  x(index: number): number {
    return this.data[index * 2] as number;
  }

  y(index: number): number {
    return this.data[index * 2 + 1] as number;
  }
}

/** Appends (x, y) unless it is closer than `min` to the last point. */
function pushSpaced(out: PointBuffer, min: number, x: number, y: number): void {
  if (out.count > 0) {
    const dx = x - out.x(out.count - 1);
    const dy = y - out.y(out.count - 1);
    if (dx * dx + dy * dy < min * min) return;
  }
  out.push(x, y);
}

function pushQuadratic(
  out: PointBuffer,
  step: number,
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
): void {
  const length = Math.hypot(cx - x0, cy - y0) + Math.hypot(x1 - cx, y1 - cy);
  const steps = Math.max(1, Math.min(64, Math.ceil(length / step)));
  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    const u = 1 - t;
    pushSpaced(out, step, u * u * x0 + 2 * u * t * cx + t * t * x1, u * u * y0 + 2 * u * t * cy + t * t * y1);
  }
}

/**
 * Smooths a freehand polyline with quadratic curves through segment midpoints (each input point is a control
 * point), flattened to segments of about `step` pixels; intermediate points closer than `step` to the previous one
 * are dropped. Starts and ends exactly on the input endpoints and stays inside the input's bounding box.
 */
export function smoothPolyline(points: ArrayLike<number>, out: PointBuffer, step = 2): void {
  const flatten = Math.max(1, step);
  out.reset();
  const count = points.length >> 1;
  if (count === 0) return;
  const px = (i: number): number => points[i * 2] as number;
  const py = (i: number): number => points[i * 2 + 1] as number;
  out.push(px(0), py(0));
  if (count === 1) return;
  if (count === 2) {
    out.push(px(1), py(1));
    return;
  }
  let sx = px(0);
  let sy = py(0);
  for (let i = 1; i < count - 1; i++) {
    const mx = (px(i) + px(i + 1)) / 2;
    const my = (py(i) + py(i + 1)) / 2;
    pushQuadratic(out, flatten, sx, sy, px(i), py(i), mx, my);
    sx = mx;
    sy = my;
  }
  out.push(px(count - 1), py(count - 1));
}

/**
 * Walks a polyline and calls `visit` at its start and then every `spacing` pixels of travelled distance,
 * so stamps stay evenly spaced however fast the pointer moved.
 */
export function forEachSpaced(
  points: ArrayLike<number>,
  count: number,
  spacing: number,
  visit: (x: number, y: number) => void,
): void {
  if (count <= 0) return;
  const step = Math.max(0.25, spacing);
  let x = points[0] as number;
  let y = points[1] as number;
  visit(x, y);
  let carry = 0;
  for (let i = 1; i < count; i++) {
    const nx = points[i * 2] as number;
    const ny = points[i * 2 + 1] as number;
    const length = Math.hypot(nx - x, ny - y);
    if (length > 0) {
      let t = step - carry;
      while (t <= length) {
        const f = t / length;
        visit(x + (nx - x) * f, y + (ny - y) * f);
        t += step;
      }
      carry = length - (t - step);
    }
    x = nx;
    y = ny;
  }
}
