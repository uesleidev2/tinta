import type { BrushKind } from '@tinta/shared';
import { airbrush } from './airbrush.js';
import { calligraphyBrush, calligraphyPen } from './calligraphy.js';
import { crayonBrush } from './crayon.js';
import { markerBrush } from './marker.js';
import { naturalPencilBrush } from './natural-pencil.js';
import { oilBrush } from './oil.js';
import { roundBrush } from './round.js';
import type { Brush } from './types.js';
import { watercolorBrush } from './watercolor.js';

export type { Brush, BrushInput } from './types.js';

export const BRUSHES: Readonly<Record<BrushKind, Brush>> = {
  brush: roundBrush,
  'calligraphy-brush': calligraphyBrush,
  'calligraphy-pen': calligraphyPen,
  airbrush,
  oil: oilBrush,
  crayon: crayonBrush,
  marker: markerBrush,
  'natural-pencil': naturalPencilBrush,
  watercolor: watercolorBrush,
};
