import { createId, type Rect, type TextOp } from '@tinta/shared';
import { getApp } from '../../state/store.js';
import type { Editor } from '../editor.js';
import { getInteraction, setInteraction } from '../interaction.js';
import { normalizeRect, rectContains } from '../geometry.js';
import { cursors } from './cursors.js';
import type { Tool, ToolPointer } from './tool.js';

const PREVIEW_INTERVAL_MS = 120;
const MIN_DRAG = 4;

/** Text boxes edited in a DOM textarea and rasterized once on commit. */
export class TextTool implements Tool {
  readonly id = 'text' as const;
  private drag: { startX: number; startY: number } | null = null;
  private previewTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly editor: Editor) {}

  cursor(): string {
    return cursors.text;
  }

  hasPendingWork(): boolean {
    return getInteraction().textBox !== null;
  }

  down(p: ToolPointer): void {
    if (p.button !== 0) return;
    const box = getInteraction().textBox;
    if (box) {
      if (!rectContains(box.rect, p.x, p.y)) this.commit();
      return;
    }
    const x = Math.round(p.x);
    const y = Math.round(p.y);
    this.drag = { startX: x, startY: y };
    setInteraction({ textBox: { id: createId(), rect: this.defaultRect(x, y), value: '' } });
  }

  move(p: ToolPointer): void {
    const drag = this.drag;
    const box = getInteraction().textBox;
    if (!drag || !box) return;
    const x = Math.round(p.x);
    const y = Math.round(p.y);
    if (Math.abs(x - drag.startX) < MIN_DRAG && Math.abs(y - drag.startY) < MIN_DRAG) return;
    const rect = normalizeRect(drag.startX, drag.startY, x, y);
    const minHeight = this.lineHeight();
    setInteraction({ textBox: { ...box, rect: { ...rect, width: Math.max(rect.width, 20), height: Math.max(rect.height, minHeight) } } });
  }

  up(): void {
    this.drag = null;
  }

  key(e: KeyboardEvent): boolean {
    if (!getInteraction().textBox) return false;
    if (e.key === 'Escape') {
      this.commit();
      return true;
    }
    return false;
  }

  finish(): void {
    this.drag = null;
    this.commit();
  }

  cancel(): boolean {
    const box = getInteraction().textBox;
    if (!box) return false;
    this.editor.session.sendPreview({ type: 'end', id: box.id });
    this.close();
    return true;
  }

  settingsChanged(): void {
    if (getInteraction().textBox) this.schedulePreview();
  }

  setValue(value: string): void {
    const box = getInteraction().textBox;
    if (!box) return;
    setInteraction({ textBox: { ...box, value } });
    this.schedulePreview();
    this.editor.notifyToolStateChanged();
  }

  /** Grows the box so typed text stays visible (height in document pixels). */
  fitHeight(height: number): void {
    const box = getInteraction().textBox;
    if (!box || height <= box.rect.height) return;
    setInteraction({ textBox: { ...box, rect: { ...box.rect, height: Math.ceil(height) } } });
  }

  moveBox(rect: Rect): void {
    const box = getInteraction().textBox;
    if (box) setInteraction({ textBox: { ...box, rect } });
    this.schedulePreview();
  }

  private lineHeight(): number {
    return Math.round(getApp().text.fontSize * 1.2);
  }

  private defaultRect(x: number, y: number): Rect {
    const size = getApp().text.fontSize;
    return { x, y, width: Math.max(160, size * 8), height: Math.round(size * 1.2) + 4 };
  }

  private buildOp(): TextOp | null {
    const box = getInteraction().textBox;
    if (!box) return null;
    const state = getApp();
    const t = state.text;
    return {
      kind: 'text',
      rect: box.rect,
      text: box.value,
      style: {
        fontFamily: t.fontFamily,
        fontSize: t.fontSize,
        bold: t.bold,
        italic: t.italic,
        underline: t.underline,
        strikethrough: t.strikethrough,
      },
      color: state.primary,
      background: t.background ? state.secondary : null,
      opacity: state.opacity / 100,
    };
  }

  private schedulePreview(): void {
    if (this.previewTimer !== null) return;
    this.previewTimer = setTimeout(() => {
      this.previewTimer = null;
      const box = getInteraction().textBox;
      const op = this.buildOp();
      if (box && op) this.editor.session.sendPreview({ type: 'text', id: box.id, op });
    }, PREVIEW_INTERVAL_MS);
  }

  private commit(): void {
    const box = getInteraction().textBox;
    if (!box) return;
    const op = this.buildOp();
    if (op && op.text.trim().length > 0) this.editor.submit(op, { id: box.id });
    else this.editor.session.sendPreview({ type: 'end', id: box.id });
    this.close();
  }

  private close(): void {
    if (this.previewTimer !== null) clearTimeout(this.previewTimer);
    this.previewTimer = null;
    setInteraction({ textBox: null });
    this.editor.notifyToolStateChanged();
  }
}
