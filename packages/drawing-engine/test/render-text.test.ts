import { describe, expect, it } from 'vitest';
import { fontString, textLineHeight, wrapText, type MeasureText } from '../src/render/index.js';
import { baselineOffset, fontFamilyList } from '../src/render/text.js';

const mono: MeasureText = (s) => s.length * 10;

describe('wrapText', () => {
  it('keeps short text on one line', () => {
    expect(wrapText('hello world', 200, mono)).toEqual(['hello world']);
  });

  it('wraps at word boundaries and drops the hanging space', () => {
    expect(wrapText('hello world again', 120, mono)).toEqual(['hello world', 'again']);
    expect(wrapText('aaa bbb', 30, mono)).toEqual(['aaa', 'bbb']);
  });

  it('honours explicit newlines, including empty lines', () => {
    expect(wrapText('a\n\nb', 100, mono)).toEqual(['a', '', 'b']);
    expect(wrapText('a\r\nb', 100, mono)).toEqual(['a', 'b']);
    expect(wrapText('', 100, mono)).toEqual(['']);
  });

  it('breaks words longer than the line by character', () => {
    expect(wrapText('abcdefghij', 40, mono)).toEqual(['abcd', 'efgh', 'ij']);
    expect(wrapText('xx abcdefghij', 40, mono)).toEqual(['xx', 'abcd', 'efgh', 'ij']);
  });

  it('puts at least one character per line in very narrow boxes', () => {
    expect(wrapText('abc', 0, mono)).toEqual(['a', 'b', 'c']);
  });

  it('keeps leading indentation', () => {
    expect(wrapText('  a b', 100, mono)).toEqual(['  a b']);
  });

  it('does not split surrogate pairs', () => {
    expect(wrapText('😀😀😀', 20, (s) => Array.from(s).length * 10)).toEqual(['😀😀', '😀']);
  });

  it('uses the injected measure function (proportional fonts)', () => {
    const wide: MeasureText = (s) => [...s].reduce((w, ch) => w + (ch === 'W' ? 30 : 10), 0);
    expect(wrapText('WW ii', 60, wide)).toEqual(['WW', 'ii']);
  });
});

describe('text style', () => {
  it('computes line height as round(fontSize * 1.2)', () => {
    expect(textLineHeight(11)).toBe(13);
    expect(textLineHeight(16)).toBe(19);
    expect(textLineHeight(48)).toBe(58);
  });

  it('builds a CSS font string with the editor fallback stack', () => {
    expect(fontString({ fontFamily: 'Arial', fontSize: 24, bold: true, italic: true, underline: false, strikethrough: false })).toBe(
      'italic 700 24px "Arial", "Segoe UI", system-ui, sans-serif',
    );
    expect(fontString({ fontFamily: 'Segoe UI', fontSize: 11, bold: false, italic: false, underline: true, strikethrough: true })).toBe(
      '400 11px "Segoe UI", "Segoe UI", system-ui, sans-serif',
    );
  });

  it('strips quotes from family names so the font string stays valid', () => {
    expect(fontFamilyList('Evil", serif')).toBe('"Evil, serif", "Segoe UI", system-ui, sans-serif');
    expect(fontFamilyList('  ')).toBe('"Segoe UI", system-ui, sans-serif');
  });

  it('places the baseline with CSS-style half leading', () => {
    expect(baselineOffset(24, 16, 4)).toBe(18);
  });
});
