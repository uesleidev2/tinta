import type { Rect } from '@tinta/shared';
import { forEachPixel, intensity } from './adjust-color.js';
import type { PixelBuffer } from './flood-fill.js';
import { createPrng } from './prng.js';

/*
 * Paint.NET effects that look at neighboring pixels, in integer or plain float arithmetic (no trigonometry in the
 * per-pixel path), so every JS engine produces the same bytes. Neighbors are read from the whole image buffer
 * (clamped at its edges); only pixels inside `area` (and `inside`) are written.
 */

const clampByte = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : v);

/** Box widths (odd) of three box blurs approximating a Gaussian of standard deviation `sigma`. */
export function gaussianBoxes(sigma: number): number[] {
  if (sigma <= 0) return [];
  const n = 3;
  const ideal = Math.sqrt((12 * sigma * sigma) / n + 1);
  let wl = Math.floor(ideal);
  if (wl % 2 === 0) wl--;
  const wu = wl + 2;
  const m = Math.round((12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4));
  return Array.from({ length: n }, (_, i) => (i < m ? wl : wu));
}

/** Box widths for a Paint.NET blur radius (standard deviation (radius + 1) / 2); none for radius 0. */
export function blurBoxes(radius: number): number[] {
  return radius > 0 ? gaussianBoxes((radius + 1) / 2).filter((w) => w > 1) : [];
}

/** How far (in pixels) the blur reads around each pixel. */
export function blurReach(radius: number): number {
  return blurBoxes(radius).reduce((sum, w) => sum + (w - 1) / 2, 0);
}

/** One horizontal box pass over a single row of interleaved RGBA values (edges clamped). */
function boxRow(src: Float32Array, dst: Float32Array, w: number, r: number): void {
  const inv = 1 / (2 * r + 1);
  const last = w - 1;
  let s0 = 0;
  let s1 = 0;
  let s2 = 0;
  let s3 = 0;
  for (let k = -r; k <= r; k++) {
    const i = (k < 0 ? 0 : k > last ? last : k) * 4;
    s0 += src[i] as number;
    s1 += src[i + 1] as number;
    s2 += src[i + 2] as number;
    s3 += src[i + 3] as number;
  }
  const lastOffset = last * 4;
  for (let x = 0; x < w; x++) {
    const o = x * 4;
    dst[o] = s0 * inv;
    dst[o + 1] = s1 * inv;
    dst[o + 2] = s2 * inv;
    dst[o + 3] = s3 * inv;
    const a = x + r + 1 > last ? lastOffset : o + (r + 1) * 4;
    const b = x - r < 0 ? 0 : o - r * 4;
    s0 += (src[a] as number) - (src[b] as number);
    s1 += (src[a + 1] as number) - (src[b + 1] as number);
    s2 += (src[a + 2] as number) - (src[b + 2] as number);
    s3 += (src[a + 3] as number) - (src[b + 3] as number);
  }
}

/** All horizontal box passes, one row at a time in small row buffers (cache friendly). */
function boxRows(buf: Float32Array, w: number, h: number, radii: readonly number[]): void {
  const stride = w * 4;
  let x = new Float32Array(stride);
  let y = new Float32Array(stride);
  for (let row = 0; row < h; row++) {
    const view = buf.subarray(row * stride, row * stride + stride);
    x.set(view);
    for (const r of radii) {
      boxRow(x, y, w, r);
      const t = x;
      x = y;
      y = t;
    }
    view.set(x);
  }
}

/** Vertical box pass walking rows in memory order with one running sum per column and channel. */
function boxVertical(src: Float32Array, dst: Float32Array, w: number, h: number, r: number, sums: Float64Array): void {
  const inv = 1 / (2 * r + 1);
  const last = h - 1;
  const stride = w * 4;
  sums.fill(0, 0, stride);
  for (let k = -r; k <= r; k++) {
    const row = (k < 0 ? 0 : k > last ? last : k) * stride;
    for (let i = 0; i < stride; i++) sums[i] = (sums[i] as number) + (src[row + i] as number);
  }
  for (let y = 0; y < h; y++) {
    const out = y * stride;
    const add = y + r + 1;
    const sub = y - r;
    const a = (add > last ? last : add) * stride;
    const b = (sub < 0 ? 0 : sub) * stride;
    for (let i = 0; i < stride; i++) {
      const s = sums[i] as number;
      dst[out + i] = s * inv;
      sums[i] = s + (src[a + i] as number) - (src[b + i] as number);
    }
  }
}

/**
 * Gaussian blur on premultiplied color: three box passes per axis with running sums. Only IEEE-754 additions and
 * multiplications (no transcendental functions), so the bytes are the same on every JS engine.
 */
export function gaussianBlur(image: PixelBuffer, area: Rect, inside: Uint8Array | null, radius: number): void {
  const boxes = blurBoxes(radius);
  if (boxes.length === 0) return;
  const { data, width: w, height: h } = image;
  const a = new Float32Array(w * h * 4);
  const b = new Float32Array(w * h * 4);
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3] as number;
    a[i] = (data[i] as number) * alpha;
    a[i + 1] = (data[i + 1] as number) * alpha;
    a[i + 2] = (data[i + 2] as number) * alpha;
    a[i + 3] = alpha * 255;
  }
  const radii = boxes.map((width) => (width - 1) / 2);
  boxRows(a, w, h, radii);
  const sums = new Float64Array(w * 4);
  let src = a;
  let dst = b;
  for (const r of radii) {
    boxVertical(src, dst, w, h, r, sums);
    const t = src;
    src = dst;
    dst = t;
  }
  const out = src;
  for (let y = 0; y < area.height; y++) {
    const row = ((area.y + y) * w + area.x) * 4;
    for (let x = 0; x < area.width; x++) {
      if (inside && !inside[y * area.width + x]) continue;
      const i = row + x * 4;
      const alpha = out[i + 3] as number;
      const outAlpha = Math.floor(alpha / 255 + 0.5);
      if (outAlpha <= 0) {
        data[i] = 0;
        data[i + 1] = 0;
        data[i + 2] = 0;
        data[i + 3] = 0;
        continue;
      }
      const k = 255 / alpha;
      data[i] = Math.floor((out[i] as number) * k + 0.5);
      data[i + 1] = Math.floor((out[i + 1] as number) * k + 0.5);
      data[i + 2] = Math.floor((out[i + 2] as number) * k + 0.5);
      data[i + 3] = outAlpha > 255 ? 255 : outAlpha;
    }
  }
}

/** Copies the image's pixels, so filters can read originals while writing results in place. */
function snapshot(image: PixelBuffer): Uint8ClampedArray {
  return new Uint8ClampedArray(image.data);
}

/**
 * Unsharp mask: each pixel moves away from the alpha-weighted 3×3 Gaussian average of its neighborhood by
 * `amount` / 10 of the difference. Alpha is unchanged.
 */
export function sharpen(image: PixelBuffer, area: Rect, inside: Uint8Array | null, amount: number): void {
  const src = snapshot(image);
  const { data, width: w, height: h } = image;
  const gain = amount / 10;
  forEachPixel(image, area, inside, (i) => {
    if (src[i + 3] === 0) return;
    const p = i >> 2;
    const px = p % w;
    const py = (p - px) / w;
    let sw = 0;
    let sr = 0;
    let sg = 0;
    let sb = 0;
    for (let dy = -1; dy <= 1; dy++) {
      const y = py + dy < 0 ? 0 : py + dy >= h ? h - 1 : py + dy;
      for (let dx = -1; dx <= 1; dx++) {
        const x = px + dx < 0 ? 0 : px + dx >= w ? w - 1 : px + dx;
        const k = (y * w + x) * 4;
        const weight = (dx === 0 ? 2 : 1) * (dy === 0 ? 2 : 1) * (src[k + 3] as number);
        sw += weight;
        sr += weight * (src[k] as number);
        sg += weight * (src[k + 1] as number);
        sb += weight * (src[k + 2] as number);
      }
    }
    const r = src[i] as number;
    const g = src[i + 1] as number;
    const b = src[i + 2] as number;
    data[i] = clampByte(Math.round(r + (r - sr / sw) * gain));
    data[i + 1] = clampByte(Math.round(g + (g - sg / sw) * gain));
    data[i + 2] = clampByte(Math.round(b + (b - sb / sw) * gain));
  });
}

/**
 * Paint.NET emboss: a directional 3×3 kernel on the luma (weights from the angle, quantized to 1/4096 so the
 * per-pixel math is integer), centered on mid gray. Alpha is unchanged.
 */
export function emboss(image: PixelBuffer, area: Rect, inside: Uint8Array | null, angle: number): void {
  const r = (angle * Math.PI) / 180;
  const q = Math.PI / 4;
  const cos = (v: number) => Math.round(Math.cos(v) * 4096);
  const weights = [cos(r + q), cos(r + 2 * q), cos(r + 3 * q), cos(r), 0, cos(r + 4 * q), cos(r - q), cos(r - 2 * q), cos(r - 3 * q)];
  const src = snapshot(image);
  const { data, width: w, height: h } = image;
  const luma = new Uint8Array(w * h);
  for (let p = 0; p < luma.length; p++) luma[p] = intensity(src[p * 4] as number, src[p * 4 + 1] as number, src[p * 4 + 2] as number);
  forEachPixel(image, area, inside, (i) => {
    const p = i >> 2;
    const px = p % w;
    const py = (p - px) / w;
    let sum = 0;
    for (let dy = -1; dy <= 1; dy++) {
      const y = py + dy < 0 ? 0 : py + dy >= h ? h - 1 : py + dy;
      for (let dx = -1; dx <= 1; dx++) {
        const x = px + dx < 0 ? 0 : px + dx >= w ? w - 1 : px + dx;
        sum += (weights[(dy + 1) * 3 + dx + 1] as number) * (luma[y * w + x] as number);
      }
    }
    const v = clampByte(128 + Math.round(sum / 4096));
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
  });
}

/**
 * Pixelate: square cells of `size` aligned to the document origin take the alpha-weighted average of their pixels
 * inside `area`. `originX`/`originY` are the document coordinates of the image's top-left pixel.
 */
export function pixelate(image: PixelBuffer, area: Rect, inside: Uint8Array | null, size: number, originX: number, originY: number): void {
  if (size <= 1) return;
  const { data, width: w } = image;
  const docX0 = originX + area.x;
  const docY0 = originY + area.y;
  const firstX = Math.floor(docX0 / size) * size;
  const firstY = Math.floor(docY0 / size) * size;
  for (let cy = firstY; cy < docY0 + area.height; cy += size) {
    const y0 = Math.max(cy, docY0) - originY;
    const y1 = Math.min(cy + size, docY0 + area.height) - originY;
    for (let cx = firstX; cx < docX0 + area.width; cx += size) {
      const x0 = Math.max(cx, docX0) - originX;
      const x1 = Math.min(cx + size, docX0 + area.width) - originX;
      let count = 0;
      let sa = 0;
      let sr = 0;
      let sg = 0;
      let sb = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * w + x) * 4;
          const a = data[i + 3] as number;
          count++;
          sa += a;
          sr += a * (data[i] as number);
          sg += a * (data[i + 1] as number);
          sb += a * (data[i + 2] as number);
        }
      }
      if (count === 0) continue;
      const r = sa > 0 ? Math.round(sr / sa) : 0;
      const g = sa > 0 ? Math.round(sg / sa) : 0;
      const b = sa > 0 ? Math.round(sb / sa) : 0;
      const a = Math.round(sa / count);
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          if (inside && !inside[(y - area.y) * area.width + (x - area.x)]) continue;
          const i = (y * w + x) * 4;
          data[i] = r;
          data[i + 1] = g;
          data[i + 2] = b;
          data[i + 3] = a;
        }
      }
    }
  }
}

/**
 * Paint.NET Add noise: luma noise of strength `intensity` plus per-channel color noise scaled by `saturation`
 * (percent), on `coverage` percent of the pixels. Approximately Gaussian (sums of uniforms) from a PRNG seeded
 * by the op, drawing a fixed count of numbers per pixel of `area` in row-major order.
 */
export function addNoise(image: PixelBuffer, area: Rect, inside: Uint8Array | null, amount: number, saturation: number, coverage: number, seed: number): void {
  if (amount === 0 || coverage === 0) return;
  const next = createPrng(seed);
  const { data, width: w } = image;
  const lumaScale = amount * 1.5;
  const colorScale = (amount * saturation * 0.75) / 100;
  for (let y = 0; y < area.height; y++) {
    for (let x = 0; x < area.width; x++) {
      const covered = next() * 100 < coverage;
      const lum = (next() + next() + next() + next() - 2) * lumaScale;
      const nr = (next() + next() - 1) * colorScale;
      const ng = (next() + next() - 1) * colorScale;
      const nb = (next() + next() - 1) * colorScale;
      if (!covered || (inside && !inside[y * area.width + x])) continue;
      const i = ((area.y + y) * w + area.x + x) * 4;
      if (data[i + 3] === 0) continue;
      data[i] = clampByte(Math.round((data[i] as number) + lum + nr));
      data[i + 1] = clampByte(Math.round((data[i + 1] as number) + lum + ng));
      data[i + 2] = clampByte(Math.round((data[i + 2] as number) + lum + nb));
    }
  }
}
