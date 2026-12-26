import { getApp, setApp } from '../../state/store.js';
import type { Editor } from '../editor.js';
import { nextZoom } from '../geometry.js';
import { cursors } from './cursors.js';
import type { Tool, ToolPointer } from './tool.js';

/** Max per-channel difference still treated as the same color, so antialiased edges fill cleanly. */
const FILL_TOLERANCE = 32;

abstract class InstantTool implements Tool {
  abstract readonly id: Tool['id'];
  abstract cursor(): string;
  abstract down(p: ToolPointer): void;
  move(): void {}
  up(): void {}
  finish(): void {}
  cancel(): boolean {
    return false;
  }
}

export class FillTool extends InstantTool {
  readonly id = 'fill' as const;
  constructor(private readonly editor: Editor) {
    super();
  }
  cursor(): string {
    return cursors.fill;
  }
  down(p: ToolPointer): void {
    if (p.button !== 0 && p.button !== 2) return;
    const x = Math.floor(p.x);
    const y = Math.floor(p.y);
    const doc = this.editor.doc;
    if (x < 0 || y < 0 || x >= doc.width || y >= doc.height) return;
    const state = getApp();
    this.editor.submit({
      kind: 'fill',
      x,
      y,
      color: p.button === 2 ? state.secondary : state.primary,
      opacity: state.opacity / 100,
      tolerance: FILL_TOLERANCE,
    });
  }
}

export class PickerTool extends InstantTool {
  readonly id = 'picker' as const;
  constructor(private readonly editor: Editor) {
    super();
  }
  cursor(): string {
    return cursors.picker;
  }
  down(p: ToolPointer): void {
    const color = this.editor.view.pickColor(p.x, p.y);
    if (!color) return;
    if (p.button === 2) setApp({ secondary: color });
    else setApp({ primary: color });
    this.editor.setTool(getApp().previousTool);
  }
}

export class MagnifierTool extends InstantTool {
  readonly id = 'magnifier' as const;
  constructor(private readonly editor: Editor) {
    super();
  }
  cursor(): string {
    return cursors.zoomIn;
  }
  down(p: ToolPointer): void {
    this.editor.view.anchorZoom(p.clientX, p.clientY);
    setApp({ zoom: nextZoom(getApp().zoom, p.button === 2 ? -1 : 1) });
  }
}
