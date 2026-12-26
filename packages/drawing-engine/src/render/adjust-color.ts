import type { Rect } from '@tinta/shared';
import type { PixelBuffer } from './flood-fill.js';

/*
 * Per-pixel Paint.NET adjustments on straight (non-premultiplied) RGBA. Integer or plain float arithmetic only
 * (no trigonometry or pow), so every JS engine produces the same bytes. Alpha is never changed.
 */

/** Paint.NET's intensity (luma) byte. */
export function intensity(r: number, g: number, b: number): number {
  return (7471 * b + 38470 * g + 19595 * r) >> 16;
}

const clampByte = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : v);

/** Calls `visit(i)` with the byte offset of every pixel in `area` (image coordinates) that `inside` allows. */
export function forEachPixel(image: PixelBuffer, area: Rect, inside: Uint8Array | null, visit: (i: number) => void): void {
  for (let y = 0; y < area.height; y++) {
    const row = ((area.y + y) * image.width + area.x) * 4;
    const maskRow = y * area.width;
    for (let x = 0; x < area.width; x++) {
      if (inside && !inside[maskRow + x]) continue;
      visit(row + x * 4);
    }
  }
}

/** Applies per-channel lookup tables (256 entries each). */
function applyLut(image: PixelBuffer, area: Rect, inside: Uint8Array | null, lr: Uint8Array, lg: Uint8Array, lb: Uint8Array): void {
  const d = image.data;
  forEachPixel(image, area, inside, (i) => {
    d[i] = lr[d[i] as number] as number;
    d[i + 1] = lg[d[i + 1] as number] as number;
    d[i + 2] = lb[d[i + 2] as number] as number;
  });
}

export function invert(image: PixelBuffer, area: Rect, inside: Uint8Array | null): void {
  const d = image.data;
  forEachPixel(image, area, inside, (i) => {
    d[i] = 255 - (d[i] as number);
    d[i + 1] = 255 - (d[i + 1] as number);
    d[i + 2] = 255 - (d[i + 2] as number);
  });
}

export function blackAndWhite(image: PixelBuffer, area: Rect, inside: Uint8Array | null): void {
  const d = image.data;
  forEachPixel(image, area, inside, (i) => {
    const v = intensity(d[i] as number, d[i + 1] as number, d[i + 2] as number);
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
  });
}

/** Classic sepia tone matrix in 1/1024 fixed point. */
export function sepia(image: PixelBuffer, area: Rect, inside: Uint8Array | null): void {
  const d = image.data;
  forEachPixel(image, area, inside, (i) => {
    const r = d[i] as number;
    const g = d[i + 1] as number;
    const b = d[i + 2] as number;
    d[i] = clampByte((402 * r + 787 * g + 194 * b + 512) >> 10);
    d[i + 1] = clampByte((357 * r + 702 * g + 172 * b + 512) >> 10);
    d[i + 2] = clampByte((279 * r + 547 * g + 134 * b + 512) >> 10);
  });
}

/** Paint.NET posterize: each channel snaps to the nearest of `levels` evenly spaced values. */
export function posterize(image: PixelBuffer, area: Rect, inside: Uint8Array | null, levels: number): void {
  const n = Math.max(2, Math.min(256, Math.round(levels)));
  const lut = new Uint8Array(256);
  for (let c = 0; c < 256; c++) {
    const j = Math.trunc((c * (n - 1) + 127) / 255);
    lut[c] = Math.trunc((255 * j) / (n - 1));
  }
  applyLut(image, area, inside, lut, lut, lut);
}

/**
 * Paint.NET auto-level: stretches each channel so the darkest and brightest 0.5% of the selected pixels
 * (ignoring fully transparent ones) map to 0 and 255.
 */
export function autoLevel(image: PixelBuffer, area: Rect, inside: Uint8Array | null): void {
  const d = image.data;
  const hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)] as const;
  let total = 0;
  forEachPixel(image, area, inside, (i) => {
    if (d[i + 3] === 0) return;
    total++;
    hist[0][d[i] as number]!++;
    hist[1][d[i + 1] as number]!++;
    hist[2][d[i + 2] as number]!++;
  });
  if (total === 0) return;
  const clip = Math.floor(total * 0.005);
  const luts = hist.map((h) => {
    let lo = 0;
    for (let acc = 0; lo < 255; lo++) {
      acc += h[lo] as number;
      if (acc > clip) break;
    }
    let hi = 255;
    for (let acc = 0; hi > 0; hi--) {
      acc += h[hi] as number;
      if (acc > clip) break;
    }
    const lut = new Uint8Array(256);
    for (let c = 0; c < 256; c++) lut[c] = hi > lo ? clampByte(Math.round(((c - lo) * 255) / (hi - lo))) : c;
    return lut;
  });
  applyLut(image, area, inside, luts[0]!, luts[1]!, luts[2]!);
}

/** Paint.NET Brightness / Contrast (both -100..100), luma-based shift table as in Paint.NET 3. */
export function brightnessContrast(image: PixelBuffer, area: Rect, inside: Uint8Array | null, brightness: number, contrast: number): void {
  if (brightness === 0 && contrast === 0) return;
  let multiply = 1;
  let divide = 1;
  if (contrast < 0) {
    multiply = contrast + 100;
    divide = 100;
  } else if (contrast > 0) {
    multiply = 100;
    divide = 100 - contrast;
  }
  const d = image.data;
  if (divide === 0) {
    forEachPixel(image, area, inside, (i) => {
      const v = intensity(d[i] as number, d[i + 1] as number, d[i + 2] as number) + brightness < 128 ? 0 : 255;
      d[i] = v;
      d[i + 1] = v;
      d[i + 2] = v;
    });
    return;
  }
  const shifts = new Int32Array(256);
  for (let v = 0; v < 256; v++) {
    shifts[v] =
      divide === 100
        ? Math.trunc(((v - 127) * multiply) / divide) + 127 - v + brightness
        : Math.trunc(((v - 127 + brightness) * multiply) / divide) + 127 - v;
  }
  forEachPixel(image, area, inside, (i) => {
    const shift = shifts[intensity(d[i] as number, d[i + 1] as number, d[i + 2] as number)] as number;
    d[i] = clampByte((d[i] as number) + shift);
    d[i + 1] = clampByte((d[i + 1] as number) + shift);
    d[i + 2] = clampByte((d[i + 2] as number) + shift);
  });
}

/**
 * Paint.NET Hue / Saturation: saturation (0..200%) scales the distance from the luma, hue (-180..180°) rotates
 * the HSV hue, lightness (-100..100) blends toward white or black. Neutral values leave pixels untouched.
 */
export function hueSaturation(image: PixelBuffer, area: Rect, inside: Uint8Array | null, hue: number, saturation: number, lightness: number): void {
  if (hue === 0 && saturation === 100 && lightness === 0) return;
  const d = image.data;
  const satFactor = Math.trunc((saturation * 1024) / 100);
  const shift = (((hue % 360) + 360) % 360) / 60;
  forEachPixel(image, area, inside, (i) => {
    let r = d[i] as number;
    let g = d[i + 1] as number;
    let b = d[i + 2] as number;
    if (saturation !== 100) {
      const v = intensity(r, g, b);
      r = clampByte((v * 1024 + (r - v) * satFactor) >> 10);
      g = clampByte((v * 1024 + (g - v) * satFactor) >> 10);
      b = clampByte((v * 1024 + (b - v) * satFactor) >> 10);
    }
    if (shift !== 0) {
      const max = r > g ? (r > b ? r : b) : g > b ? g : b;
      const min = r < g ? (r < b ? r : b) : g < b ? g : b;
      const delta = max - min;
      if (delta > 0) {
        let h = max === r ? (g - b) / delta : max === g ? 2 + (b - r) / delta : 4 + (r - g) / delta;
        h += shift;
        while (h < 0) h += 6;
        while (h >= 6) h -= 6;
        const sector = Math.floor(h);
        const f = h - sector;
        const up = min + delta * f;
        const down = max - delta * f;
        const [rf, gf, bf] =
          sector === 0 ? [max, up, min]
          : sector === 1 ? [down, max, min]
          : sector === 2 ? [min, max, up]
          : sector === 3 ? [min, down, max]
          : sector === 4 ? [up, min, max]
          : [max, min, down];
        r = clampByte(Math.round(rf));
        g = clampByte(Math.round(gf));
        b = clampByte(Math.round(bf));
      }
    }
    if (lightness > 0) {
      r = Math.round(r + ((255 - r) * lightness) / 100);
      g = Math.round(g + ((255 - g) * lightness) / 100);
      b = Math.round(b + ((255 - b) * lightness) / 100);
    } else if (lightness < 0) {
      r = Math.round((r * (100 + lightness)) / 100);
      g = Math.round((g * (100 + lightness)) / 100);
      b = Math.round((b * (100 + lightness)) / 100);
    }
    d[i] = r;
    d[i + 1] = g;
    d[i + 2] = b;
  });
}
