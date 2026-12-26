import type { Rect } from '@tinta/shared';

export interface PixelBuffer {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** 1 once a pixel is filled, so it is never tested again. */
let filled = new Uint8Array(0);
/** Pending spans: parent row, first and last x, direction of the row to scan. */
let stack = new Int32Array(0);

function push(top: number, y: number, x1: number, x2: number, dy: number): number {
  if (top + 4 > stack.length) {
    const next = new Int32Array(Math.max(1024, stack.length * 2));
    next.set(stack);
    stack = next;
  }
  stack[top] = y;
  stack[top + 1] = x1;
  stack[top + 2] = x2;
  stack[top + 3] = dy;
  return top + 4;
}

/**
 * Scanline flood fill from pixel (x, y). A pixel joins the region when every channel (RGBA) differs from the seed
 * pixel by at most `tolerance`; the region is 4-connected. Region pixels are replaced by `rgba` when its alpha
 * is 255, otherwise `rgba` is blended source-over onto them. Iterative span fill (Heckbert's seed fill), which
 * tests each pixel about once.
 * Returns the bounding box of changed pixels, or null when nothing changed.
 */
export function floodFill(
  image: PixelBuffer,
  x: number,
  y: number,
  rgba: readonly [number, number, number, number],
  tolerance: number,
): Rect | null {
  const { data, width, height } = image;
  const sx = Math.floor(x);
  const sy = Math.floor(y);
  if (sx < 0 || sy < 0 || sx >= width || sy >= height) return null;
  const [fr, fg, fb, fa] = rgba;
  if (fa <= 0) return null;
  const seed = (sy * width + sx) * 4;
  const r0 = data[seed] as number;
  const g0 = data[seed + 1] as number;
  const b0 = data[seed + 2] as number;
  const a0 = data[seed + 3] as number;
  if (fa >= 255 && r0 === fr && g0 === fg && b0 === fb && a0 === 255 && tolerance <= 0) return null;
  const tol = Math.max(0, tolerance);
  const total = width * height;
  if (filled.length < total) filled = new Uint8Array(total);
  else filled.fill(0, 0, total);

  // Channel lookup tables (or a single 32-bit compare for exact fills) keep the per-pixel test branch-light.
  const words = data.byteOffset % 4 === 0 ? new Uint32Array(data.buffer, data.byteOffset, total) : null;
  const seedWord = words ? (words[sy * width + sx] as number) : 0;
  const near = (c: number): Uint8Array => {
    const table = new Uint8Array(256);
    for (let v = Math.max(0, c - tol); v <= Math.min(255, c + tol); v++) table[v] = 1;
    return table;
  };
  const tr = near(r0);
  const tg = near(g0);
  const tb = near(b0);
  const ta = near(a0);
  const exact = words !== null && tol === 0;
  const ok = (p: number): boolean => {
    if (filled[p] !== 0) return false;
    if (exact) return words![p] === seedWord;
    const i = p << 2;
    return ((tr[data[i] as number] as number) & (tg[data[i + 1] as number] as number) & (tb[data[i + 2] as number] as number) & (ta[data[i + 3] as number] as number)) !== 0;
  };
  let fillWord = 0;
  if (words && fa >= 255) {
    const bytes = new Uint8Array(new Uint32Array(1).buffer);
    bytes.set([fr, fg, fb, 255]);
    fillWord = new Uint32Array(bytes.buffer)[0] as number;
  }
  const sa = fa / 255;
  const paint = (p: number): void => {
    const i = p * 4;
    if (fa >= 255) {
      data[i] = fr;
      data[i + 1] = fg;
      data[i + 2] = fb;
      data[i + 3] = 255;
      return;
    }
    const da = (data[i + 3] as number) / 255;
    const oa = sa + da * (1 - sa);
    const k = da * (1 - sa);
    data[i] = Math.round((fr * sa + (data[i] as number) * k) / oa);
    data[i + 1] = Math.round((fg * sa + (data[i + 1] as number) * k) / oa);
    data[i + 2] = Math.round((fb * sa + (data[i + 2] as number) * k) / oa);
    data[i + 3] = Math.round(oa * 255);
  };

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  const fillSpan = (y: number, a: number, b: number): void => {
    const row = y * width;
    filled.fill(1, row + a, row + b + 1);
    if (words && fa >= 255) words.fill(fillWord, row + a, row + b + 1);
    else for (let i = a; i <= b; i++) paint(row + i);
    if (a < minX) minX = a;
    if (b > maxX) maxX = b;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  };
  const spawn = (top: number, y: number, x1: number, x2: number, dy: number): number =>
    y + dy >= 0 && y + dy < height ? push(top, y, x1, x2, dy) : top;

  let top = spawn(0, sy, sx, sx, 1);
  top = spawn(top, sy + 1, sx, sx, -1);
  while (top > 0) {
    top -= 4;
    const dy = stack[top + 3] as number;
    const y = (stack[top] as number) + dy;
    const x1 = stack[top + 1] as number;
    const x2 = stack[top + 2] as number;
    const row = y * width;
    let x = x1;
    let l: number;
    if (ok(row + x)) {
      while (x > 0 && ok(row + x - 1)) x--;
      l = x;
      if (l < x1) top = spawn(top, y, l, x1 - 1, -dy);
      x = x1;
    } else {
      x = x1 + 1;
      while (x <= x2 && !ok(row + x)) x++;
      if (x > x2) continue;
      l = x;
    }
    for (;;) {
      let e = x;
      while (e + 1 < width && ok(row + e + 1)) e++;
      fillSpan(y, l, e);
      top = spawn(top, y, l, e, dy);
      if (e > x2) top = spawn(top, y, x2 + 1, e, -dy);
      x = e + 2;
      while (x <= x2 && !ok(row + x)) x++;
      if (x > x2) break;
      l = x;
    }
  }
  if (maxX < 0) return null;
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}
