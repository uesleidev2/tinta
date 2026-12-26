/**
 * Pure, deterministic pixel math for the background-removal pipeline (no DOM or runtime dependencies).
 * Resampling follows Pillow's antialiased BILINEAR filter: a triangle kernel widened by the
 * downscale factor, so it is a plain bilinear interpolation when upscaling.
 */

interface Weights {
  start: Int32Array;
  count: Int32Array;
  taps: number;
  weights: Float32Array;
}

function computeWeights(srcSize: number, dstSize: number): Weights {
  const scale = srcSize / dstSize;
  const support = Math.max(1, scale);
  const taps = Math.ceil(support) * 2 + 1;
  const start = new Int32Array(dstSize);
  const count = new Int32Array(dstSize);
  const weights = new Float32Array(dstSize * taps);
  for (let i = 0; i < dstSize; i++) {
    const center = (i + 0.5) * scale;
    const lo = Math.max(0, Math.floor(center - support + 0.5));
    const hi = Math.min(srcSize, Math.floor(center + support + 0.5));
    let total = 0;
    const n = Math.min(taps, hi - lo);
    for (let k = 0; k < n; k++) {
      const w = Math.max(0, 1 - Math.abs((lo + k + 0.5 - center) / support));
      weights[i * taps + k] = w;
      total += w;
    }
    if (total > 0) for (let k = 0; k < n; k++) weights[i * taps + k]! /= total;
    start[i] = lo;
    count[i] = n;
  }
  return { start, count, taps, weights };
}

/** Resizes an interleaved image with `channels` values per pixel; returns floats in the source's value range. */
export function resample(
  src: ArrayLike<number>,
  srcW: number,
  srcH: number,
  channels: number,
  dstW: number,
  dstH: number,
): Float32Array {
  const wx = computeWeights(srcW, dstW);
  const wy = computeWeights(srcH, dstH);
  const tmp = new Float32Array(dstW * srcH * channels);
  for (let y = 0; y < srcH; y++) {
    const rowIn = y * srcW * channels;
    const rowOut = y * dstW * channels;
    for (let x = 0; x < dstW; x++) {
      const s = wx.start[x]!;
      const n = wx.count[x]!;
      const wo = x * wx.taps;
      for (let c = 0; c < channels; c++) {
        let acc = 0;
        for (let k = 0; k < n; k++) acc += src[rowIn + (s + k) * channels + c]! * wx.weights[wo + k]!;
        tmp[rowOut + x * channels + c] = acc;
      }
    }
  }
  const out = new Float32Array(dstW * dstH * channels);
  const stride = dstW * channels;
  for (let y = 0; y < dstH; y++) {
    const s = wy.start[y]!;
    const n = wy.count[y]!;
    const wo = y * wy.taps;
    const rowOut = y * stride;
    for (let k = 0; k < n; k++) {
      const w = wy.weights[wo + k]!;
      const rowIn = (s + k) * stride;
      for (let i = 0; i < stride; i++) out[rowOut + i]! += tmp[rowIn + i]! * w;
    }
  }
  return out;
}

/** Returns RGBA pixels composited over white (or the input itself when it is fully opaque). */
export function flattenOnWhite(rgba: Uint8ClampedArray): Uint8ClampedArray {
  let opaque = true;
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] !== 255) {
      opaque = false;
      break;
    }
  }
  if (opaque) return rgba;
  const out = new Uint8ClampedArray(rgba.length);
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3]! / 255;
    const bg = 255 * (1 - a);
    out[i] = rgba[i]! * a + bg;
    out[i + 1] = rgba[i + 1]! * a + bg;
    out[i + 2] = rgba[i + 2]! * a + bg;
    out[i + 3] = 255;
  }
  return out;
}

/** Converts resized RGBA floats (0..255) to a normalized planar NCHW float tensor. */
export function toModelInput(
  rgba: Float32Array,
  size: number,
  mean: readonly [number, number, number],
  std: readonly [number, number, number],
): Float32Array {
  const plane = size * size;
  const out = new Float32Array(plane * 3);
  for (let i = 0; i < plane; i++) {
    for (let c = 0; c < 3; c++) out[c * plane + i] = (rgba[i * 4 + c]! / 255 - mean[c]!) / std[c]!;
  }
  return out;
}

/** Min-max normalizes the network's saliency map to 0..1 (as rembg does for U-2-Net). */
export function toProbability(raw: ArrayLike<number>): Float32Array {
  const out = new Float32Array(raw.length);
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < raw.length; i++) {
    const v = raw[i]!;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const range = hi - lo;
  if (!(range > 1e-6)) return out.fill(Math.min(1, Math.max(0, hi)));
  for (let i = 0; i < raw.length; i++) out[i] = (raw[i]! - lo) / range;
  return out;
}

/** Mean over a (2r+1)² window clipped at the borders. */
export function boxMean(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let acc = 0;
    for (let x = 0; x <= Math.min(r, w - 1); x++) acc += src[row + x]!;
    for (let x = 0; x < w; x++) {
      const lo = Math.max(0, x - r);
      const hi = Math.min(w - 1, x + r);
      tmp[row + x] = acc / (hi - lo + 1);
      if (x + r + 1 < w) acc += src[row + x + r + 1]!;
      if (x - r >= 0) acc -= src[row + x - r]!;
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = 0; y <= Math.min(r, h - 1); y++) acc += tmp[y * w + x]!;
    for (let y = 0; y < h; y++) {
      const lo = Math.max(0, y - r);
      const hi = Math.min(h - 1, y + r);
      out[y * w + x] = acc / (hi - lo + 1);
      if (y + r + 1 < h) acc += tmp[(y + r + 1) * w + x]!;
      if (y - r >= 0) acc -= tmp[(y - r) * w + x]!;
    }
  }
  return out;
}

function luma(r: number, g: number, b: number): number {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

export interface RefineOptions {
  /** Guided-filter window radius in working-resolution pixels; 0 disables refinement. */
  radius: number;
  /** Guided-filter regularization (0..1 intensity scale); larger is smoother. */
  eps: number;
}

/**
 * Upscales a low-resolution probability mask to the full image size, optionally snapping its edges to
 * the image with a fast guided filter (He & Sun, 2015): coefficients are solved on the working-resolution
 * grid, bilinearly upsampled, and applied against the full-resolution luminance.
 */
export function upscaleMask(
  mask: Float32Array,
  workW: number,
  workH: number,
  guide: Float32Array | null,
  image: Uint8ClampedArray,
  width: number,
  height: number,
  refine: RefineOptions,
): Uint8ClampedArray {
  const n = workW * workH;
  let coefA: Float32Array | null = null;
  let coefB = mask;
  if (guide && refine.radius > 0) {
    const ip = new Float32Array(n);
    const ii = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      ip[i] = guide[i]! * mask[i]!;
      ii[i] = guide[i]! * guide[i]!;
    }
    const r = refine.radius;
    const meanI = boxMean(guide, workW, workH, r);
    const meanP = boxMean(mask, workW, workH, r);
    const corrIP = boxMean(ip, workW, workH, r);
    const corrII = boxMean(ii, workW, workH, r);
    const a = ip;
    const b = ii;
    for (let i = 0; i < n; i++) {
      const mi = meanI[i]!;
      const ai = (corrIP[i]! - mi * meanP[i]!) / (corrII[i]! - mi * mi + refine.eps);
      a[i] = ai;
      b[i] = meanP[i]! - ai * mi;
    }
    coefA = boxMean(a, workW, workH, r);
    coefB = boxMean(b, workW, workH, r);
  }

  const out = new Uint8ClampedArray(width * height);
  const x0s = new Int32Array(width);
  const x1s = new Int32Array(width);
  const fxs = new Float32Array(width);
  const sx = workW / width;
  for (let x = 0; x < width; x++) {
    const fx = Math.min(workW - 1, Math.max(0, (x + 0.5) * sx - 0.5));
    const x0 = Math.floor(fx);
    x0s[x] = x0;
    x1s[x] = Math.min(workW - 1, x0 + 1);
    fxs[x] = fx - x0;
  }
  const sy = workH / height;
  for (let y = 0; y < height; y++) {
    const fy = Math.min(workH - 1, Math.max(0, (y + 0.5) * sy - 0.5));
    const y0 = Math.floor(fy);
    const r0 = y0 * workW;
    const r1 = Math.min(workH - 1, y0 + 1) * workW;
    const ty = fy - y0;
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const x0 = x0s[x]!;
      const x1 = x1s[x]!;
      const tx = fxs[x]!;
      const w00 = (1 - tx) * (1 - ty);
      const w01 = tx * (1 - ty);
      const w10 = (1 - tx) * ty;
      const w11 = tx * ty;
      let v = coefB[r0 + x0]! * w00 + coefB[r0 + x1]! * w01 + coefB[r1 + x0]! * w10 + coefB[r1 + x1]! * w11;
      if (coefA) {
        const p = (row + x) * 4;
        const av = coefA[r0 + x0]! * w00 + coefA[r0 + x1]! * w01 + coefA[r1 + x0]! * w10 + coefA[r1 + x1]! * w11;
        v += av * luma(image[p]!, image[p + 1]!, image[p + 2]!);
      }
      out[row + x] = Math.round(Math.min(1, Math.max(0, v)) * 255);
    }
  }
  return out;
}

/** Luminance (0..1) of resized RGBA floats (0..255). */
export function lumaPlane(rgba: Float32Array): Float32Array {
  const out = new Float32Array(rgba.length / 4);
  for (let i = 0; i < out.length; i++) out[i] = luma(rgba[i * 4]!, rgba[i * 4 + 1]!, rgba[i * 4 + 2]!);
  return out;
}

/** Size of the grid the guided filter runs on: the image itself, capped so the long side is at most `cap`. */
export function workingSize(width: number, height: number, cap: number): { w: number; h: number } {
  const scale = Math.min(1, cap / Math.max(width, height));
  return { w: Math.max(1, Math.round(width * scale)), h: Math.max(1, Math.round(height * scale)) };
}
