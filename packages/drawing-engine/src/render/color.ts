import type { Color } from '@tinta/shared';

export type Rgb = [number, number, number];

const HEX = /^#([0-9a-f]{6})$/i;

/** Parses a "#rrggbb" color. Throws on anything else: ops are validated before they reach the rasterizer. */
export function parseColor(color: Color): Rgb {
  const match = HEX.exec(color);
  if (!match?.[1]) throw new Error(`invalid color "${color}"`);
  const value = Number.parseInt(match[1], 16);
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}
