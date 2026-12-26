import type { Rect } from '@tinta/shared';

export interface PixelBuffer {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

let visited = new Uint8Array(0);
let stack = new Int32Array(0);

function push(top: number, x: number, y: number): number {
  if (top + 2 > stack.length) {
    const next = new Int32Array(Math.max(1024, stack.length * 2));
    next.set(stack);
    stack = next;
  }
  stack[top] = x;
  stack[top + 1] = y;
  return top + 2;
}

/**
 * Scanline flood fill from pixel (x, y). A pixel joins the region when every channel (RGBA) differs from the seed
 * pixel by at most `tolerance`; the region is 4-connected. Region pixels are replaced by `rgba` when its alpha
 * is 255, otherwise `rgba` is blended source-over onto them. Iterative, O(pixels).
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
  if (visited.length < total) visited = new Uint8Array(total);
  else visited.fill(0, 0, total);

  const matches = (p: number): boolean => {
    const i = p * 4;
    return (
      Math.abs((data[i] as number) - r0) <= tol &&
      Math.abs((data[i + 1] as number) - g0) <= tol &&
      Math.abs((data[i + 2] as number) - b0) <= tol &&
      Math.abs((data[i + 3] as number) - a0) <= tol
    );
  };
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
  let top = push(0, sx, sy);
  while (top > 0) {
    top -= 2;
    const px = stack[top] as number;
    const py = stack[top + 1] as number;
    const row = py * width;
    if (visited[row + px] || !matches(row + px)) continue;
    let left = px;
    while (left > 0 && !visited[row + left - 1] && matches(row + left - 1)) left--;
    let right = px;
    while (right < width - 1 && !visited[row + right + 1] && matches(row + right + 1)) right++;
    for (let i = left; i <= right; i++) {
      visited[row + i] = 1;
      paint(row + i);
    }
    if (left < minX) minX = left;
    if (right > maxX) maxX = right;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
    for (let ny = py - 1; ny <= py + 1; ny += 2) {
      if (ny < 0 || ny >= height) continue;
      const nrow = ny * width;
      let inRun = false;
      for (let i = left; i <= right; i++) {
        const ok = !visited[nrow + i] && matches(nrow + i);
        if (ok && !inRun) top = push(top, i, ny);
        inRun = ok;
      }
    }
  }
  if (maxX < 0) return null;
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}
