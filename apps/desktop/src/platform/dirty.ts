import { getApp } from '../state/store.js';
import type { Editor } from '../editor/editor.js';

/** `pixelsVersion` when the picture last matched a file on disk (or a blank new canvas). */
let cleanVersion = getApp().pixelsVersion;
let settling = 0;

export function markClean(version = getApp().pixelsVersion): void {
  cleanVersion = version;
}

/** Unsaved changes: pixels changed since the last open, save or new picture. */
export function isDirty(): boolean {
  return getApp().pixelsVersion !== cleanVersion;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Marks clean once the ops of an open or new picture have committed (the version stops moving). */
export async function settleClean(editor: Editor): Promise<void> {
  const run = ++settling;
  let last = -1;
  for (let i = 0; i < 40 && run === settling; i++) {
    await editor.doc.idle();
    await sleep(50);
    const version = getApp().pixelsVersion;
    if (version === last) break;
    last = version;
  }
  if (run === settling) markClean();
}
