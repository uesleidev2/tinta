import { isTauri } from '@tauri-apps/api/core';
import { createTranslator, type Translate } from '../i18n/index.js';
import { getApp } from '../state/store.js';

/** True inside the Tauri desktop app (Windows); false in a browser, where every native path is skipped. */
export function isNative(): boolean {
  return isTauri();
}

/** A translator for code that runs outside React. */
export function translator(): Translate {
  return createTranslator(getApp().language);
}

/** Commands implemented in `src-tauri/src`. */
export const COMMAND = {
  takeLaunchFiles: 'take_launch_files',
  readImageFile: 'read_image_file',
  writeImageFile: 'write_image_file',
  setWallpaper: 'set_wallpaper',
} as const;

/** Emitted by the Rust side when a second launch or "Open with" queued files for `take_launch_files`. */
export const OPEN_FILES_EVENT = 'tinta://open-files';
