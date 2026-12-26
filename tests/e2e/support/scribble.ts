import type { Page } from '@playwright/test';
import { click, drag, pickColor, setSize, shortcut, stroke, useShape, useTool, type Point } from './app.js';

/** Small deterministic PRNG (mulberry32) so every run draws the same thing. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const COLORS = ['Black', 'Red', 'Orange', 'Green', 'Turquoise', 'Indigo', 'Purple', 'Brown', 'Gold', 'Lime'];
const SHAPES = ['Rectangle', 'Oval', 'Triangle', 'Diamond', 'Line', 'Five-point star'];

export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type OpKind = 'brush' | 'pencil' | 'shape' | 'fill';

/** Draws `count` mixed operations (brush/pencil strokes, shapes, fills) at random spots inside `area`. */
export async function scribble(page: Page, random: () => number, count: number, area: Area, kinds: OpKind[] = ['brush', 'pencil', 'shape', 'fill']): Promise<void> {
  const pt = (): Point => ({ x: Math.round(area.x + random() * area.width), y: Math.round(area.y + random() * area.height) });
  for (let i = 0; i < count; i++) {
    const kind = kinds[Math.floor(random() * kinds.length)]!;
    await pickColor(page, COLORS[Math.floor(random() * COLORS.length)]!);
    if (kind === 'brush' || kind === 'pencil') {
      await useTool(page, kind);
      if (kind === 'brush') await setSize(page, 2 + Math.floor(random() * 20));
      const start = pt();
      const n = 8 + Math.floor(random() * 16);
      const points: Point[] = [start];
      for (let j = 1; j < n; j++) {
        const prev = points[j - 1]!;
        points.push({
          x: Math.max(area.x, Math.min(area.x + area.width, prev.x + Math.round((random() - 0.5) * 40))),
          y: Math.max(area.y, Math.min(area.y + area.height, prev.y + Math.round((random() - 0.5) * 40))),
        });
      }
      await stroke(page, points);
    } else if (kind === 'shape') {
      await useShape(page, SHAPES[Math.floor(random() * SHAPES.length)]!);
      const a = pt();
      const b = { x: Math.min(area.x + area.width, a.x + 20 + Math.round(random() * 120)), y: Math.min(area.y + area.height, a.y + 20 + Math.round(random() * 90)) };
      await drag(page, a, b, 4);
      await shortcut(page, 'Enter');
    } else {
      await useTool(page, 'fill');
      await click(page, pt());
    }
  }
}
