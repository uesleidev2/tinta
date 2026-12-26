import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { message } from '@tauri-apps/plugin-dialog';
import { createLogger } from '@tinta/shared';
import type { Editor } from '../editor/editor.js';
import { setRecentPathReader } from '../editor/recent.js';
import { getApp, pushNotice, useApp } from '../state/store.js';
import { isDirty, settleClean } from './dirty.js';
import { openPath, readPath, saveNative } from './files.js';
import { COMMAND, isNative, OPEN_FILES_EVENT, translator } from './native.js';

export { isNative } from './native.js';
export { noteOpened, openNative, pickImage, saveNative } from './files.js';
export { setWallpaper, WALLPAPER_STYLES, type WallpaperStyle } from './wallpaper.js';

const log = createLogger('platform');

/** Opens the files queued by the Rust side (command line, "Open with", a second launch); Paint opens the first. */
async function openLaunchFiles(editor: Editor): Promise<void> {
  const paths = await invoke<string[]>(COMMAND.takeLaunchFiles);
  const first = paths[0];
  if (first) await openPath(editor, translator(), first);
}

/** Paint's prompt when closing with unsaved changes: Save, Don't save or Cancel. True when the window may close. */
export async function confirmClose(editor: Editor): Promise<boolean> {
  if (!isDirty()) return true;
  const t = translator();
  const save = t('platform.save');
  const dontSave = t('platform.dontSave');
  const answer = await message(t('platform.unsaved', { name: getApp().fileName ?? t('untitled') }), {
    title: t('appName'),
    kind: 'warning',
    buttons: { yes: save, no: dontSave, cancel: t('dialog.cancel') },
  });
  if (answer === dontSave || answer === 'No') return true;
  if (answer !== save && answer !== 'Yes') return false;
  try {
    return (await saveNative(editor, t)) && !isDirty();
  } catch (error) {
    pushNotice('error', error instanceof Error ? error.message : String(error));
    return false;
  }
}

/**
 * Desktop-app integration (Tauri): launch files, a second instance's files, Recent by path and the unsaved-changes
 * prompt on close. Does nothing in a browser. Returns a disposer.
 */
export function installPlatform(editor: Editor): () => void {
  if (!isNative()) return () => undefined;
  const disposers: Array<() => void> = [];
  let disposed = false;
  const keep = (promise: Promise<() => void>) =>
    void promise.then((off) => (disposed ? off() : disposers.push(off))).catch((error: unknown) => log.warn('platform listener failed', error));

  setRecentPathReader(readPath);
  disposers.push(() => setRecentPathReader(null));
  disposers.push(
    useApp.subscribe(
      (s) => s.fileName,
      (name) => {
        if (name === null) void settleClean(editor);
      },
    ),
  );

  const openQueued = () => void openLaunchFiles(editor).catch((error: unknown) => log.warn('could not open launch files', error));
  keep(listen(OPEN_FILES_EVENT, openQueued));
  openQueued();

  const window = getCurrentWindow();
  let closing = false;
  keep(
    window.onCloseRequested(async (event) => {
      event.preventDefault();
      if (closing) return;
      closing = true;
      try {
        if (await confirmClose(editor)) await window.destroy();
      } finally {
        closing = false;
      }
    }),
  );

  return () => {
    disposed = true;
    for (const off of disposers.splice(0)) off();
  };
}
