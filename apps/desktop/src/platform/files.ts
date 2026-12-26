import { invoke } from '@tauri-apps/api/core';
import { open as openDialog, save as saveDialog, type DialogFilter } from '@tauri-apps/plugin-dialog';
import { createLogger } from '@tinta/shared';
import type { Translate } from '../i18n/index.js';
import { getApp, pushNotice, setApp } from '../state/store.js';
import type { Editor } from '../editor/editor.js';
import { EXPORT_FORMATS, exportBlob, FORMAT, formatForName, openImage, type ExportFormat } from '../editor/actions.js';
import { addRecent } from '../editor/recent.js';
import { markClean, settleClean } from './dirty.js';
import { COMMAND, translator } from './native.js';

const log = createLogger('platform');

/** Extensions the webview can decode (TIFF is written but not read). */
const OPEN_EXTENSIONS = ['png', 'jpg', 'jpeg', 'jpe', 'jfif', 'bmp', 'dib', 'gif', 'webp', 'ico'];

const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  jpe: 'image/jpeg',
  jfif: 'image/jpeg',
  bmp: 'image/bmp',
  dib: 'image/bmp',
  gif: 'image/gif',
  webp: 'image/webp',
  ico: 'image/x-icon',
};

const FILTER: Record<ExportFormat, { name: string; extensions: string[] }> = {
  png: { name: 'PNG (*.png)', extensions: ['png'] },
  jpeg: { name: 'JPEG (*.jpg;*.jpeg;*.jpe;*.jfif)', extensions: ['jpg', 'jpeg', 'jpe', 'jfif'] },
  bmp: { name: 'BMP (*.bmp;*.dib)', extensions: ['bmp', 'dib'] },
  gif: { name: 'GIF (*.gif)', extensions: ['gif'] },
  tiff: { name: 'TIFF (*.tif;*.tiff)', extensions: ['tif', 'tiff'] },
  webp: { name: 'WEBP (*.webp)', extensions: ['webp'] },
};

/** Paths of files read from disk, so Save can write back to the file that was opened. */
const filePaths = new WeakMap<File, string>();
/** The file Save writes to (the one opened or saved last), or null for a new picture. */
let currentPath: string | null = null;

export function baseName(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

function dirName(path: string): string {
  const i = Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/'));
  return i > 0 ? path.slice(0, i) : '';
}

function mimeFor(name: string): string {
  return MIME_BY_EXT[name.toLowerCase().split('.').pop() ?? ''] ?? 'application/octet-stream';
}

export function getCurrentPath(): string | null {
  return currentPath;
}

/** Reads an image file through the Rust side into a File the editor can open. */
export async function readPath(path: string): Promise<File> {
  const data = await invoke<ArrayBuffer>(COMMAND.readImageFile, { path });
  const name = baseName(path);
  const file = new File([data], name, { type: mimeFor(name) });
  filePaths.set(file, path);
  return file;
}

/** Native Open dialog for one image; null when cancelled. */
export async function pickImage(t: Translate = translator()): Promise<File | null> {
  const path = await openDialog({
    multiple: false,
    directory: false,
    filters: [
      { name: t('platform.imageFiles'), extensions: OPEN_EXTENSIONS },
      { name: t('platform.allFiles'), extensions: ['*'] },
    ],
  });
  return typeof path === 'string' ? readPath(path) : null;
}

/** Called by `openImage`: Save now targets the opened file when Tinta can write its format; nothing is unsaved yet. */
export function noteOpened(editor: Editor, file: File): void {
  const path = filePaths.get(file);
  currentPath = path && formatForName(path) ? path : null;
  void settleClean(editor);
}

/** Opens a file from disk like File > Open and adds it to Recent. */
export async function openFromDisk(editor: Editor, t: Translate, file: File): Promise<void> {
  if (!(await openImage(editor, t, file))) return;
  const path = filePaths.get(file);
  if (path) void addRecent({ name: file.name, path });
}

export async function openNative(editor: Editor, t: Translate): Promise<void> {
  const file = await pickImage(t);
  if (file) await openFromDisk(editor, t, file);
}

export async function openPath(editor: Editor, t: Translate, path: string): Promise<void> {
  let file: File;
  try {
    file = await readPath(path);
  } catch (error) {
    log.warn(`could not read ${path}`, error);
    pushNotice('error', t('notice.recentMissing', { name: baseName(path) }));
    return;
  }
  await openFromDisk(editor, t, file);
}

/** Native Save dialog; the chosen extension picks the format, like Paint. Null when cancelled. */
async function chooseTarget(t: Translate, format: ExportFormat): Promise<{ path: string; format: ExportFormat } | null> {
  const name = `${(getApp().fileName ?? t('untitled')).replace(/\.[^.]+$/, '')}.${FORMAT[format].ext}`;
  const dir = currentPath ? dirName(currentPath) : '';
  const filters: DialogFilter[] = [format, ...EXPORT_FORMATS.filter((f) => f !== format)].map((f) => FILTER[f]);
  const picked = await saveDialog({ defaultPath: dir ? `${dir}\\${name}` : name, filters });
  if (!picked) return null;
  const chosen = formatForName(picked);
  return chosen ? { path: picked, format: chosen } : { path: `${picked}.${FORMAT[format].ext}`, format };
}

/**
 * Save in the desktop app: writes back to the opened/saved file in its own format; Save as, a new picture or a
 * different format asks for a file with the native dialog.
 */
export async function saveNative(editor: Editor, t: Translate, format?: ExportFormat, forceNew = false): Promise<boolean> {
  if (!getApp().fileName) currentPath = null;
  const existing = currentPath ? formatForName(currentPath) : null;
  const chosen = format ?? existing ?? formatForName(getApp().fileName ?? '') ?? 'png';
  const target = currentPath && existing && !forceNew && existing === chosen ? { path: currentPath, format: chosen } : await chooseTarget(t, chosen);
  if (!target) return false;
  const version = getApp().pixelsVersion;
  const blob = await exportBlob(editor, target.format);
  await invoke(COMMAND.writeImageFile, new Uint8Array(await blob.arrayBuffer()), {
    headers: { 'x-tinta-path': encodeURIComponent(target.path) },
  });
  currentPath = target.path;
  const name = baseName(target.path);
  setApp({ fileName: name, fileInfo: { size: blob.size, saved: Date.now() } });
  markClean(version);
  void addRecent({ name, path: target.path });
  pushNotice('success', t('notice.saved', { name }), 2500);
  return true;
}
