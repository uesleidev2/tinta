import { tr } from '../i18n/runtime.js';
import { getApp, pushNotice, setApp } from '../state/store.js';
import type { AdjustEffect } from '@tinta/shared';
import * as actions from './actions.js';
import { openAdjust } from './adjust.js';
import type { Editor } from './editor.js';
import { nextZoom } from './geometry.js';

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT';
}

export function toggleFullscreen(): void {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen().catch(() => undefined);
}

export function zoomBy(editor: Editor, direction: 1 | -1): void {
  const scroller = editor.view.scroller;
  if (scroller) {
    const box = scroller.getBoundingClientRect();
    editor.view.anchorZoom(box.left + box.width / 2, box.top + box.height / 2);
  }
  setApp({ zoom: nextZoom(getApp().zoom, direction) });
}

export function newDocument(editor: Editor): void {
  if (editor.session.role !== 'solo') setApp({ dialog: { type: 'confirm-new' } });
  else editor.newDocument();
}

/** Paint.NET's Ctrl+Shift shortcuts for adjustments (Ctrl+Shift+I, invert colors, is Paint's own). */
const ADJUST_KEYS: Record<string, AdjustEffect> = { l: 'auto-level', g: 'black-and-white', u: 'hue-saturation', p: 'posterize', e: 'sepia' };

function fail(error: unknown): void {
  pushNotice('error', error instanceof Error ? error.message : String(error));
}

/** Global keyboard shortcuts matching Paint. Returns a disposer. */
export function installShortcuts(editor: Editor): () => void {
  const onKeyDown = (e: KeyboardEvent) => {
    const state = getApp();
    if (state.dialog || state.settingsOpen) return;
    const ctrl = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    const inField = isEditable(e.target);

    if (inField) {
      if (state.tool === 'text' && ctrl && (key === 'b' || key === 'i' || key === 'u')) {
        e.preventDefault();
        const prop = key === 'b' ? 'bold' : key === 'i' ? 'italic' : 'underline';
        setApp({ text: { ...state.text, [prop]: !state.text[prop] } });
      } else if (e.key === 'Escape' && editor.tool.key?.(e)) {
        e.preventDefault();
      }
      return;
    }

    if (ctrl) {
      const run = (fn: () => void | Promise<void>) => {
        e.preventDefault();
        void Promise.resolve().then(fn).catch(fail);
      };
      if (key === 'z' && !e.shiftKey) return run(() => editor.undo());
      if (key === 'y' || (key === 'z' && e.shiftKey)) return run(() => editor.redo());
      if (key === 'n') return run(() => newDocument(editor));
      if (key === 'o') return run(() => actions.openFile(editor, tr));
      if (key === 's') return run(() => actions.save(editor, tr, undefined, e.shiftKey));
      const effect = e.shiftKey ? ADJUST_KEYS[key] : undefined;
      if (effect) return run(() => openAdjust(editor, effect));
      if (key === 'p') return run(() => actions.print(editor));
      if (key === 'i' && e.shiftKey) return run(() => actions.invertColors(editor));
      if (key === 'e') return run(() => setApp({ dialog: { type: 'properties' } }));
      if (key === 'w') return run(() => setApp({ dialog: { type: 'resize' } }));
      if (key === 'a') return run(() => actions.selectAll(editor));
      if (key === 'c') return run(() => void actions.copy(editor));
      if (key === 'x' && e.shiftKey) return run(() => actions.crop(editor));
      if (key === 'x') return run(() => actions.cut(editor));
      if (key === 'g') return run(() => setApp({ showGrid: !state.showGrid }));
      if (key === 'r') return run(() => setApp({ showRulers: !state.showRulers }));
      // Paint: Ctrl + numpad plus/minus changes the line width; the main-row keys and Page Up/Down zoom.
      if (e.code === 'NumpadAdd') return run(() => actions.stepSize(1));
      if (e.code === 'NumpadSubtract') return run(() => actions.stepSize(-1));
      if (key === '=' || key === '+' || key === 'pageup') return run(() => zoomBy(editor, 1));
      if (key === '-' || key === 'pagedown') return run(() => zoomBy(editor, -1));
      return;
    }

    if (e.key === 'F11') {
      e.preventDefault();
      toggleFullscreen();
      return;
    }
    if (e.key === 'F12') {
      e.preventDefault();
      void actions.save(editor, tr, 'png', true).catch(fail);
      return;
    }
    if (editor.tool.key?.(e)) {
      e.preventDefault();
      return;
    }
    if (e.key === 'Delete' && state.hasSelection) {
      e.preventDefault();
      actions.deleteSelection(editor);
    }
  };

  const onPaste = (e: ClipboardEvent) => {
    if (isEditable(e.target) || !e.clipboardData || getApp().dialog) return;
    e.preventDefault();
    void actions.pasteFromEvent(editor, tr, e.clipboardData).catch(fail);
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('paste', onPaste);
  return () => {
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('paste', onPaste);
  };
}
