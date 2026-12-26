import type { Context2D, RenderEnv, Surface } from '../src/render/index.js';

export interface Call {
  name: string;
  args: unknown[];
}

export interface FakeCanvas {
  ctx: Context2D;
  surface: Surface;
  calls: Call[];
  pixels: Uint8ClampedArray;
  depth: () => number;
  named: (name: string) => Call[];
}

interface FakeImageData {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/**
 * Minimal recording stand-in for a 2D context: records every method call and property write, keeps an RGBA
 * pixel buffer for get/putImageData, and tracks save/restore depth.
 */
export function fakeCanvas(width: number, height: number, fill = 255): FakeCanvas {
  const calls: Call[] = [];
  const pixels = new Uint8ClampedArray(width * height * 4).fill(fill);
  let depth = 0;
  const canvas: Record<string, unknown> = { width, height };
  const target: Record<string, unknown> = {
    canvas,
    save: () => {
      depth++;
      calls.push({ name: 'save', args: [] });
    },
    restore: () => {
      depth--;
      calls.push({ name: 'restore', args: [] });
    },
    createImageData: (w: number, h: number): FakeImageData => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
    getImageData: (x: number, y: number, w: number, h: number): FakeImageData => {
      const data = new Uint8ClampedArray(w * h * 4);
      for (let row = 0; row < h; row++) {
        for (let col = 0; col < w; col++) {
          const sx = x + col;
          const sy = y + row;
          if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue;
          data.set(pixels.subarray((sy * width + sx) * 4, (sy * width + sx) * 4 + 4), (row * w + col) * 4);
        }
      }
      return { data, width: w, height: h };
    },
    putImageData: (image: FakeImageData, dx: number, dy: number, ...dirty: number[]) => {
      calls.push({ name: 'putImageData', args: [image, dx, dy, ...dirty] });
      const [x0, y0, w, h] = dirty.length === 4 ? (dirty as [number, number, number, number]) : [0, 0, image.width, image.height];
      for (let row = y0; row < y0 + h; row++) {
        for (let col = x0; col < x0 + w; col++) {
          const tx = dx + col;
          const ty = dy + row;
          if (tx < 0 || ty < 0 || tx >= width || ty >= height) continue;
          pixels.set(image.data.subarray((row * image.width + col) * 4, (row * image.width + col) * 4 + 4), (ty * width + tx) * 4);
        }
      }
    },
    measureText: (text: string) => ({ width: text.length * 8, fontBoundingBoxAscent: 12, fontBoundingBoxDescent: 4 }),
  };
  const ctx = new Proxy(target, {
    get(t, prop) {
      if (prop in t) return t[prop as string];
      return (...args: unknown[]) => {
        calls.push({ name: String(prop), args });
      };
    },
    set(t, prop, value) {
      calls.push({ name: `set:${String(prop)}`, args: [value] });
      t[prop as string] = value;
      return true;
    },
  });
  canvas.getContext = () => ctx;
  return {
    ctx: ctx as unknown as Context2D,
    surface: canvas as unknown as Surface,
    calls,
    pixels,
    depth: () => depth,
    named: (name) => calls.filter((c) => c.name === name),
  };
}

export function fakeEnv(assets: Record<string, CanvasImageSource> = {}): { env: RenderEnv; surfaces: FakeCanvas[] } {
  const surfaces: FakeCanvas[] = [];
  return {
    surfaces,
    env: {
      getAsset: (id) => assets[id] ?? null,
      createSurface: (w, h) => {
        const canvas = fakeCanvas(w, h, 0);
        surfaces.push(canvas);
        return canvas.surface;
      },
    },
  };
}
