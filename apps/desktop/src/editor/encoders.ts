/**
 * Encoders for the formats browsers cannot produce with canvas.toBlob (BMP, GIF, TIFF), matching what Paint saves:
 * 24-bit BMP, 256-color GIF, and 32-bit RGBA TIFF.
 */

/** 24-bit bottom-up BMP. Alpha must already be flattened. */
export function encodeBmp(image: ImageData): Blob {
  const { width, height, data } = image;
  const row = Math.ceil((width * 3) / 4) * 4;
  const size = 54 + row * height;
  const buf = new ArrayBuffer(size);
  const v = new DataView(buf);
  const out = new Uint8Array(buf);
  v.setUint16(0, 0x4d42, true);
  v.setUint32(2, size, true);
  v.setUint32(10, 54, true);
  v.setUint32(14, 40, true);
  v.setInt32(18, width, true);
  v.setInt32(22, height, true);
  v.setUint16(26, 1, true);
  v.setUint16(28, 24, true);
  v.setUint32(34, row * height, true);
  v.setInt32(38, 3780, true);
  v.setInt32(42, 3780, true);
  for (let y = 0; y < height; y++) {
    let o = 54 + (height - 1 - y) * row;
    let i = y * width * 4;
    for (let x = 0; x < width; x++, i += 4) {
      out[o++] = data[i + 2]!;
      out[o++] = data[i + 1]!;
      out[o++] = data[i]!;
    }
  }
  return new Blob([buf], { type: 'image/bmp' });
}

/** Baseline uncompressed RGBA TIFF (little endian, unassociated alpha). */
export function encodeTiff(image: ImageData): Blob {
  const { width, height, data } = image;
  const entries = 12;
  const ifd = 8;
  const ifdSize = 2 + entries * 12 + 4;
  const bitsAt = ifd + ifdSize;
  const resAt = bitsAt + 8;
  const pixelsAt = resAt + 16;
  const buf = new ArrayBuffer(pixelsAt + data.length);
  const v = new DataView(buf);
  v.setUint16(0, 0x4949, true);
  v.setUint16(2, 42, true);
  v.setUint32(4, ifd, true);
  v.setUint16(ifd, entries, true);
  let p = ifd + 2;
  const tag = (id: number, type: number, count: number, value: number) => {
    v.setUint16(p, id, true);
    v.setUint16(p + 2, type, true);
    v.setUint32(p + 4, count, true);
    if (type === 3 && count === 1) v.setUint16(p + 8, value, true);
    else v.setUint32(p + 8, value, true);
    p += 12;
  };
  tag(256, 4, 1, width);
  tag(257, 4, 1, height);
  tag(258, 3, 4, bitsAt);
  tag(259, 3, 1, 1);
  tag(262, 3, 1, 2);
  tag(273, 4, 1, pixelsAt);
  tag(277, 3, 1, 4);
  tag(278, 4, 1, height);
  tag(279, 4, 1, data.length);
  tag(282, 5, 1, resAt);
  tag(283, 5, 1, resAt + 8);
  tag(338, 3, 1, 2);
  v.setUint32(p, 0, true);
  for (let i = 0; i < 4; i++) v.setUint16(bitsAt + i * 2, 8, true);
  v.setUint32(resAt, 96, true);
  v.setUint32(resAt + 4, 1, true);
  v.setUint32(resAt + 8, 96, true);
  v.setUint32(resAt + 12, 1, true);
  new Uint8Array(buf, pixelsAt).set(data);
  return new Blob([buf], { type: 'image/tiff' });
}

interface Box {
  colors: Uint32Array;
  start: number;
  end: number;
}

/** Median cut over 5-bit-per-channel buckets; exact palette when the picture has at most 256 colors. */
export function buildPalette(data: Uint8ClampedArray, max = 256): number[] {
  const exact = new Map<number, number>();
  for (let i = 0; i < data.length && exact.size <= max; i += 4) exact.set((data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!, 1);
  if (exact.size <= max) return [...exact.keys()];
  const counts = new Uint32Array(32768);
  const sums = new Float64Array(32768 * 3);
  for (let i = 0; i < data.length; i += 4) {
    const bucket = ((data[i]! >> 3) << 10) | ((data[i + 1]! >> 3) << 5) | (data[i + 2]! >> 3);
    counts[bucket]!++;
    sums[bucket * 3] = sums[bucket * 3]! + data[i]!;
    sums[bucket * 3 + 1] = sums[bucket * 3 + 1]! + data[i + 1]!;
    sums[bucket * 3 + 2] = sums[bucket * 3 + 2]! + data[i + 2]!;
  }
  const used: number[] = [];
  for (let c = 0; c < counts.length; c++) if (counts[c]! > 0) used.push(c);
  const colors = Uint32Array.from(used);
  const channel = (c: number, ch: number) => (c >> (10 - ch * 5)) & 31;
  const boxes: Box[] = [{ colors, start: 0, end: colors.length }];
  while (boxes.length < max) {
    let best = -1;
    let bestScore = 0;
    let bestChannel = 0;
    for (let b = 0; b < boxes.length; b++) {
      const box = boxes[b]!;
      if (box.end - box.start < 2) continue;
      let pixels = 0;
      const lo = [31, 31, 31];
      const hi = [0, 0, 0];
      for (let i = box.start; i < box.end; i++) {
        const c = box.colors[i]!;
        pixels += counts[c]!;
        for (let ch = 0; ch < 3; ch++) {
          const value = channel(c, ch);
          if (value < lo[ch]!) lo[ch] = value;
          if (value > hi[ch]!) hi[ch] = value;
        }
      }
      const ranges = [hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!];
      const ch = ranges.indexOf(Math.max(...ranges));
      const score = ranges[ch]! * Math.sqrt(pixels);
      if (score > bestScore) {
        bestScore = score;
        best = b;
        bestChannel = ch;
      }
    }
    if (best < 0) break;
    const box = boxes[best]!;
    const slice = box.colors.subarray(box.start, box.end);
    slice.sort((a, b) => channel(a, bestChannel) - channel(b, bestChannel));
    let total = 0;
    for (let i = 0; i < slice.length; i++) total += counts[slice[i]!]!;
    let acc = 0;
    let split = 1;
    for (let i = 0; i < slice.length - 1; i++) {
      acc += counts[slice[i]!]!;
      if (acc >= total / 2) {
        split = i + 1;
        break;
      }
      split = i + 1;
    }
    boxes.splice(best, 1, { colors: box.colors, start: box.start, end: box.start + split }, { colors: box.colors, start: box.start + split, end: box.end });
  }
  return boxes.map((box) => {
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    for (let i = box.start; i < box.end; i++) {
      const c = box.colors[i]!;
      r += sums[c * 3]!;
      g += sums[c * 3 + 1]!;
      b += sums[c * 3 + 2]!;
      n += counts[c]!;
    }
    return (Math.round(r / n) << 16) | (Math.round(g / n) << 8) | Math.round(b / n);
  });
}

function nearestIndexer(palette: number[]): (r: number, g: number, b: number) => number {
  const cache = new Map<number, number>();
  return (r, g, b) => {
    const key = (r << 16) | (g << 8) | b;
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    let best = 0;
    let bestDistance = Infinity;
    for (let i = 0; i < palette.length; i++) {
      const c = palette[i]!;
      const dr = ((c >> 16) & 255) - r;
      const dg = ((c >> 8) & 255) - g;
      const db = (c & 255) - b;
      const d = dr * dr * 2 + dg * dg * 4 + db * db * 3;
      if (d < bestDistance) {
        bestDistance = d;
        best = i;
        if (d === 0) break;
      }
    }
    cache.set(key, best);
    return best;
  };
}

/** Variable-code-size GIF LZW. */
function lzw(indices: Uint8Array, minCodeSize: number): Uint8Array {
  const clear = 1 << minCodeSize;
  const eoi = clear + 1;
  const out: number[] = [];
  let bitBuffer = 0;
  let bitCount = 0;
  let codeSize = minCodeSize + 1;
  const emit = (code: number) => {
    bitBuffer |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      out.push(bitBuffer & 255);
      bitBuffer >>>= 8;
      bitCount -= 8;
    }
  };
  let table = new Map<number, number>();
  let next = eoi + 1;
  emit(clear);
  let prefix = indices[0] ?? 0;
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i]!;
    const key = (prefix << 8) | k;
    const code = table.get(key);
    if (code !== undefined) {
      prefix = code;
      continue;
    }
    emit(prefix);
    if (next < 4096) {
      table.set(key, next++);
      if (next > 1 << codeSize && codeSize < 12) codeSize++;
    } else {
      emit(clear);
      table = new Map();
      next = eoi + 1;
      codeSize = minCodeSize + 1;
    }
    prefix = k;
  }
  emit(prefix);
  emit(eoi);
  if (bitCount > 0) out.push(bitBuffer & 255);
  return Uint8Array.from(out);
}

/** 256-color GIF89a. Alpha must already be flattened. */
export function encodeGif(image: ImageData): Blob {
  const { width, height, data } = image;
  const palette = buildPalette(data);
  let bits = 1;
  while (1 << bits < palette.length) bits++;
  const tableSize = 1 << bits;
  const index = nearestIndexer(palette);
  const indices = new Uint8Array(width * height);
  for (let i = 0, j = 0; j < indices.length; i += 4, j++) indices[j] = index(data[i]!, data[i + 1]!, data[i + 2]!);
  const minCodeSize = Math.max(2, bits);
  const compressed = lzw(indices, minCodeSize);
  const parts: number[] = [];
  const push16 = (n: number) => parts.push(n & 255, (n >> 8) & 255);
  for (const ch of 'GIF89a') parts.push(ch.charCodeAt(0));
  push16(width);
  push16(height);
  parts.push(0x80 | 0x70 | (bits - 1), 0, 0);
  for (let i = 0; i < tableSize; i++) {
    const c = palette[i] ?? 0;
    parts.push((c >> 16) & 255, (c >> 8) & 255, c & 255);
  }
  parts.push(0x2c);
  push16(0);
  push16(0);
  push16(width);
  push16(height);
  parts.push(0, minCodeSize);
  const header = Uint8Array.from(parts);
  const blocks: Uint8Array[] = [header];
  for (let i = 0; i < compressed.length; i += 255) {
    const chunk = compressed.subarray(i, i + 255);
    blocks.push(Uint8Array.of(chunk.length), chunk);
  }
  blocks.push(Uint8Array.of(0, 0x3b));
  return new Blob(blocks as BlobPart[], { type: 'image/gif' });
}
