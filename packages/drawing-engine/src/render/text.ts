import type { TextOp, TextStyle } from '@tinta/shared';
import { drawWithOpacity } from './composite.js';
import { pixelRect } from './rect.js';
import type { Context2D, RenderEnv } from './types.js';

export interface TextLine {
  text: string;
  /** Top of the line box in document pixels. */
  y: number;
  width: number;
}

export interface TextLayout {
  lines: TextLine[];
  lineHeight: number;
}

export type MeasureText = (text: string) => number;

/** CSS font family list matching the in-app text editor. */
export function fontFamilyList(family: string): string {
  const clean = family.replace(/["\\]/g, '').trim();
  return clean ? `"${clean}", "Segoe UI", system-ui, sans-serif` : '"Segoe UI", system-ui, sans-serif';
}

export function fontString(style: TextStyle): string {
  return `${style.italic ? 'italic ' : ''}${style.bold ? '700' : '400'} ${style.fontSize}px ${fontFamilyList(style.fontFamily)}`;
}

export function textLineHeight(fontSize: number): number {
  return Math.round(fontSize * 1.2);
}

function breakLongWord(word: string, maxWidth: number, measure: MeasureText, out: string[]): string {
  let current = '';
  for (const ch of word) {
    const next = current + ch;
    if (current && measure(next) > maxWidth) {
      out.push(current);
      current = ch;
    } else {
      current = next;
    }
  }
  return current;
}

/**
 * Greedy word wrap: explicit "\n" always breaks, words move to the next line when they would overflow
 * `maxWidth`, and a word wider than the whole line is broken by character. Trailing spaces hang (are dropped
 * from the wrapped line), like a textarea.
 */
export function wrapText(text: string, maxWidth: number, measure: MeasureText): string[] {
  const out: string[] = [];
  const limit = Math.max(1, maxWidth);
  for (const paragraph of text.replace(/\r\n?/g, '\n').split('\n')) {
    const tokens = paragraph.match(/\s+|\S+/g) ?? [];
    let line = '';
    for (const token of tokens) {
      const candidate = line + token;
      if (/^\s/.test(token)) {
        line = candidate;
        continue;
      }
      if (measure(candidate) <= limit) {
        line = candidate;
        continue;
      }
      if (line.trim()) out.push(line.trimEnd());
      line = measure(token) <= limit ? token : breakLongWord(token, limit, measure, out);
    }
    out.push(line.trimEnd());
  }
  return out;
}

/** Lays out the op's text with the font set on ctx (sets ctx.font). */
export function layoutText(ctx: Context2D, op: TextOp): TextLayout {
  ctx.font = fontString(op.style);
  const measure: MeasureText = (s) => ctx.measureText(s).width;
  const lineHeight = textLineHeight(op.style.fontSize);
  const lines = wrapText(op.text, op.rect.width, measure).map((text, i) => ({
    text,
    y: op.rect.y + i * lineHeight,
    width: measure(text),
  }));
  return { lines, lineHeight };
}

/** Baseline offset inside a line box: half-leading above the font's content area, like CSS line-height. */
export function baselineOffset(lineHeight: number, ascent: number, descent: number): number {
  return (lineHeight - (ascent + descent)) / 2 + ascent;
}

export function renderText(ctx: Context2D, op: TextOp, env: RenderEnv): void {
  const { rect, style } = op;
  if (rect.width <= 0 || rect.height <= 0) return;
  drawWithOpacity(ctx, env, pixelRect(rect), op.opacity, (target) => {
    target.beginPath();
    target.rect(rect.x, rect.y, rect.width, rect.height);
    target.clip();
    if (op.background) {
      target.fillStyle = op.background;
      target.fillRect(rect.x, rect.y, rect.width, rect.height);
    }
    if (!op.text) return;
    const layout = layoutText(target, op);
    const metrics = target.measureText('Hg');
    const ascent = metrics.fontBoundingBoxAscent || style.fontSize * 0.8;
    const descent = metrics.fontBoundingBoxDescent || style.fontSize * 0.2;
    const baseline = baselineOffset(layout.lineHeight, ascent, descent);
    const thickness = Math.max(1, Math.round(style.fontSize / 15));
    target.fillStyle = op.color;
    target.textBaseline = 'alphabetic';
    target.textAlign = 'left';
    for (const line of layout.lines) {
      if (line.y >= rect.y + rect.height) break;
      const y = line.y + baseline;
      target.fillText(line.text, rect.x, y);
      if (!line.width) continue;
      if (style.underline) target.fillRect(rect.x, Math.round(y + style.fontSize * 0.1), line.width, thickness);
      if (style.strikethrough) target.fillRect(rect.x, Math.round(y - style.fontSize * 0.3), line.width, thickness);
    }
  });
}
