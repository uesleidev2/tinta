import { blobToBase64, browserSurfaces, getContext, surfaceToBlob } from '@tinta/drawing-engine';
import { createId, createLogger, MAX_CANVAS_AREA, MAX_CANVAS_DIMENSION, type Asset, type AssetMime } from '@tinta/shared';
import type { Translate } from '../i18n/index.js';
import { getApp, pushNotice, setApp, SIZE_RANGE, sizeKeyFor } from '../state/store.js';
import type { Editor } from './editor.js';
import { encodeBmp, encodeGif, encodeTiff } from './encoders.js';
import { addRecent, ensurePermission, readRecent, removeRecent, type RecentFile } from './recent.js';
import { noteOpened, openNative, pickImage, saveNative } from '../platform/files.js';
import { isNative } from '../platform/native.js';

const log = createLogger('actions');

export type ExportFormat = 'png' | 'jpeg' | 'bmp' | 'gif' | 'tiff' | 'webp';

/** Formats Paint offers in Save as, in its order. `opaque` formats are flattened onto white like Paint does. */
export const FORMAT: Record<ExportFormat, { mime: string; ext: string; opaque: boolean }> = {
  png: { mime: 'image/png', ext: 'png', opaque: false },
  jpeg: { mime: 'image/jpeg', ext: 'jpg', opaque: true },
  bmp: { mime: 'image/bmp', ext: 'bmp', opaque: true },
  gif: { mime: 'image/gif', ext: 'gif', opaque: true },
  tiff: { mime: 'image/tiff', ext: 'tif', opaque: false },
  webp: { mime: 'image/webp', ext: 'webp', opaque: false },
};

export const EXPORT_FORMATS = Object.keys(FORMAT) as ExportFormat[];

/** The export format for a file name's extension, if it is one Tinta can write. */
export function formatForName(name: string): ExportFormat | null {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  if (ext === 'jpeg' || ext === 'jpe' || ext === 'jfif') return 'jpeg';
  if (ext === 'tiff') return 'tiff';
  return EXPORT_FORMATS.find((format) => FORMAT[format].ext === ext) ?? null;
}

const ASSET_MIMES: readonly string[] = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp'];

interface PickerType {
  description: string;
  accept: Record<string, string[]>;
}

interface FilePickerWindow {
  showSaveFilePicker?: (options: { suggestedName: string; types: PickerType[] }) => Promise<FileSystemFileHandle>;
  showOpenFilePicker?: (options: { types: PickerType[]; excludeAcceptAllOption?: boolean }) => Promise<FileSystemFileHandle[]>;
}

const OPEN_TYPES: PickerType[] = [
  { description: 'Images', accept: { 'image/*': ['.png', '.jpg', '.jpeg', '.jfif', '.bmp', '.dib', '.gif', '.webp', '.ico', '.avif'] } },
];

let saveHandle: FileSystemFileHandle | null = null;
let internalClipboard: Blob | null = null;

function fileStem(): string {
  const name = getApp().fileName;
  return name ? name.replace(/\.[^.]+$/, '') : 'tinta';
}

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

export function pickFile(accept: string): Promise<File | null> {
  if (isNative()) return pickImage();
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null), { once: true });
    input.addEventListener('cancel', () => resolve(null), { once: true });
    input.click();
  });
}

/** The flattened picture encoded as `format` (what Save, Share and the desktop app write). */
export async function exportBlob(editor: Editor, format: ExportFormat): Promise<Blob> {
  editor.finishTool();
  await editor.doc.idle();
  const doc = editor.doc;
  const spec = FORMAT[format];
  if (format === 'png' || format === 'webp') return surfaceToBlob(doc.surface, spec.mime, format === 'png' ? undefined : 0.92);
  const flat = browserSurfaces.create(doc.width, doc.height);
  const ctx = getContext(flat);
  if (spec.opaque) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, doc.width, doc.height);
  }
  ctx.drawImage(doc.surface, 0, 0);
  if (format === 'jpeg') return surfaceToBlob(flat, spec.mime, 0.92);
  const image = ctx.getImageData(0, 0, doc.width, doc.height);
  if (format === 'bmp') return encodeBmp(image);
  if (format === 'gif') return encodeGif(image);
  return encodeTiff(image);
}


function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Save: reuse the file chosen earlier when the browser supports it, otherwise download. */
/**
 * Save: like Paint, writes the file that was opened or saved before in its own format; Save as (`forceNew`) or a
 * new picture asks where to save. Without the File System Access API it downloads.
 */
export async function save(editor: Editor, t: Translate, format?: ExportFormat, forceNew = false): Promise<void> {
  if (isNative()) return void (await saveNative(editor, t, format, forceNew));
  if (!getApp().fileName) saveHandle = null;
  const chosen = format ?? formatForName(getApp().fileName ?? '') ?? 'png';
  const blob = await exportBlob(editor, chosen);
  const { ext, mime } = FORMAT[chosen];
  const picker = (window as FilePickerWindow).showSaveFilePicker;
  try {
    if (picker) {
      if (!saveHandle || forceNew || formatForName(saveHandle.name) !== chosen) {
        saveHandle = await picker({ suggestedName: `${fileStem()}.${ext}`, types: [{ description: ext.toUpperCase(), accept: { [mime]: ['.' + ext] } }] });
      } else if (!(await ensurePermission(saveHandle, 'readwrite'))) {
        return;
      }
      const writable = await saveHandle.createWritable();
      await writable.write(blob);
      await writable.close();
      setApp({ fileName: saveHandle.name, fileInfo: { size: blob.size, saved: Date.now() } });
      void addRecent({ name: saveHandle.name, handle: saveHandle });
      pushNotice('success', t('notice.saved', { name: saveHandle.name }), 2500);
      return;
    }
    const name = `${fileStem()}.${ext}`;
    download(blob, name);
    setApp({ fileName: name, fileInfo: { size: blob.size, saved: Date.now() } });
  } catch (error) {
    if (isAbort(error)) return;
    log.error('save failed', error);
    throw error;
  }
}

export async function share(editor: Editor): Promise<void> {
  const blob = await exportBlob(editor, 'png');
  const file = new File([blob], `${fileStem()}.png`, { type: 'image/png' });
  try {
    await navigator.share({ files: [file], title: fileStem() });
  } catch (error) {
    if (!isAbort(error)) log.error('share failed', error);
  }
}

export function canShareFiles(): boolean {
  if (typeof navigator.canShare !== 'function') return false;
  try {
    return navigator.canShare({ files: [new File([new Uint8Array(1)], 'x.png', { type: 'image/png' })] });
  } catch {
    return false;
  }
}

async function decodeImage(blob: Blob, t: Translate): Promise<ImageBitmap | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch (error) {
    log.warn('image decode failed', error);
    pushNotice('error', t('notice.importFailed'));
    return null;
  }
  if (bitmap.width > MAX_CANVAS_DIMENSION || bitmap.height > MAX_CANVAS_DIMENSION || bitmap.width * bitmap.height > MAX_CANVAS_AREA) {
    bitmap.close();
    pushNotice('error', t('notice.imageTooLarge', { max: MAX_CANVAS_DIMENSION }));
    return null;
  }
  return bitmap;
}

async function assetFrom(blob: Blob, bitmap: ImageBitmap): Promise<Asset> {
  let source = blob;
  if (!ASSET_MIMES.includes(blob.type)) {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
    source = await canvas.convertToBlob({ type: 'image/png' });
  }
  return { id: createId(), mime: source.type as AssetMime, width: bitmap.width, height: bitmap.height, data: await blobToBase64(source) };
}

/** Open: replace the canvas with the image (as undoable ops, shared with the room). False when it can't be read. */
export async function openImage(editor: Editor, t: Translate, file: File): Promise<boolean> {
  const bitmap = await decodeImage(file, t);
  if (!bitmap) return false;
  try {
    const asset = await assetFrom(file, bitmap);
    editor.tool.cancel();
    editor.newDocument(bitmap.width, bitmap.height);
    await editor.shareAsset(asset);
    editor.submit({ kind: 'image', asset: asset.id, rect: { x: 0, y: 0, width: bitmap.width, height: bitmap.height }, rotation: 0, flipX: false, flipY: false, transparentColor: null });
    setApp({ fileName: file.name, fileInfo: { size: file.size, saved: file.lastModified } });
    saveHandle = null;
    noteOpened(editor, file);
    return true;
  } finally {
    bitmap.close();
  }
}

/** File > Open: picks an image (keeping its handle so Save writes it back and Recent can reopen it). */
export async function openFile(editor: Editor, t: Translate): Promise<void> {
  if (isNative()) return openNative(editor, t);
  const picker = (window as FilePickerWindow).showOpenFilePicker;
  if (!picker) {
    const file = await pickFile('image/*');
    if (file) await openImage(editor, t, file);
    return;
  }
  let handle: FileSystemFileHandle | undefined;
  try {
    [handle] = await picker({ types: OPEN_TYPES });
  } catch (error) {
    if (isAbort(error)) return;
    throw error;
  }
  if (!handle) return;
  const file = await handle.getFile();
  if (!(await openImage(editor, t, file))) return;
  saveHandle = formatForName(file.name) ? handle : null;
  void addRecent({ name: file.name, handle });
}

/** Reopens a file from the Recent list; forgets it when it is gone or access is refused. */
export async function openRecent(editor: Editor, t: Translate, entry: RecentFile): Promise<void> {
  const file = await readRecent(entry);
  if (!file) {
    pushNotice('error', t('notice.recentMissing', { name: entry.name }));
    void removeRecent(entry.id);
    return;
  }
  if (!(await openImage(editor, t, file))) return;
  saveHandle = entry.handle && formatForName(file.name) ? entry.handle : null;
  void addRecent({ name: entry.name, ...(entry.handle ? { handle: entry.handle } : {}), ...(entry.path ? { path: entry.path } : {}) });
}

/** Paste/import: place the image as a floating selection at the top-left of the visible canvas. */
export async function pasteImage(editor: Editor, t: Translate, blob: Blob): Promise<void> {
  const bitmap = await decodeImage(blob, t);
  if (!bitmap) return;
  try {
    const doc = editor.doc;
    if (bitmap.width > doc.width || bitmap.height > doc.height) {
      editor.resizeCanvas(Math.max(doc.width, bitmap.width), Math.max(doc.height, bitmap.height));
    }
    editor.setTool('select');
    const origin = visibleOrigin(editor);
    await editor.tools.select.paste(bitmap, blob, origin.x, origin.y);
  } finally {
    bitmap.close();
  }
}

function visibleOrigin(editor: Editor): { x: number; y: number } {
  const scroller = editor.view.scroller;
  if (!scroller) return { x: 0, y: 0 };
  const box = scroller.getBoundingClientRect();
  const p = editor.view.clientToDoc(box.left, box.top);
  return { x: Math.max(0, Math.round(p.x)), y: Math.max(0, Math.round(p.y)) };
}

export async function copy(editor: Editor): Promise<boolean> {
  const blob = await editor.tools.select.toBlob();
  if (!blob) return false;
  internalClipboard = blob;
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
  } catch (error) {
    log.warn('system clipboard write unavailable; using in-app clipboard', error);
  }
  return true;
}

export async function cut(editor: Editor): Promise<void> {
  if (await copy(editor)) editor.tools.select.deleteSelection();
}

/** Paste from the menu (no paste event): try the async clipboard API, then the in-app clipboard. */
export async function pasteFromMenu(editor: Editor, t: Translate): Promise<void> {
  try {
    const items = await navigator.clipboard.read();
    for (const item of items) {
      const type = item.types.find((ty) => ty.startsWith('image/'));
      if (type) {
        await pasteImage(editor, t, await item.getType(type));
        return;
      }
    }
  } catch (error) {
    log.warn('clipboard read failed', error);
    if (!internalClipboard) pushNotice('warning', t('notice.clipboardDenied'));
  }
  if (internalClipboard) await pasteImage(editor, t, internalClipboard);
}

/** Paste event (Ctrl+V): works without clipboard permissions. */
export async function pasteFromEvent(editor: Editor, t: Translate, data: DataTransfer): Promise<boolean> {
  for (const item of data.items) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) {
        await pasteImage(editor, t, file);
        return true;
      }
    }
  }
  if (internalClipboard) {
    await pasteImage(editor, t, internalClipboard);
    return true;
  }
  return false;
}

export function selectAll(editor: Editor): void {
  editor.setTool('select');
  editor.tools.select.selectAll();
}

export function crop(editor: Editor): void {
  const rect = editor.tools.select.takeCropRect();
  if (!rect) return;
  editor.resizeCanvas(Math.max(1, rect.width), Math.max(1, rect.height), -rect.x, -rect.y);
}

export function rotate(editor: Editor, turn: 90 | 180 | 270): void {
  if (getApp().tool === 'select' && editor.tools.select.hasSelection) {
    editor.tools.select.rotate(turn);
    return;
  }
  editor.transformCanvas(turn === 90 ? 'rotate-cw' : turn === 270 ? 'rotate-ccw' : 'rotate-180');
}

export function flip(editor: Editor, horizontal: boolean): void {
  if (getApp().tool === 'select' && editor.tools.select.hasSelection) {
    editor.tools.select.flip(horizontal);
    return;
  }
  editor.transformCanvas(horizontal ? 'flip-horizontal' : 'flip-vertical');
}

export function invertSelection(editor: Editor): void {
  if (getApp().tool === 'select') editor.tools.select.invertSelection();
}

/** Inverts the colors of the selection, or of the whole picture without one. */
export function invertColors(editor: Editor): Promise<void> {
  if (getApp().tool !== 'select') editor.setTool('select');
  return editor.tools.select.invertColors();
}

/** Ctrl+Numpad +/-: one pixel thicker or thinner, within the tool's size range. */
export function stepSize(direction: 1 | -1): void {
  const state = getApp();
  const key = sizeKeyFor(state.tool);
  const [min, max] = SIZE_RANGE[key];
  const next = Math.min(max, Math.max(min, state.sizes[key] + direction));
  setApp({ sizes: { ...state.sizes, [key]: next } });
}

/** Prints just the picture, scaled to fit the page. */
export async function print(editor: Editor): Promise<void> {
  editor.finishTool();
  const blob = await surfaceToBlob(editor.doc.surface, 'image/png');
  const url = URL.createObjectURL(blob);
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden';
  document.body.append(frame);
  const doc = frame.contentDocument!;
  doc.open();
  doc.write(`<!doctype html><title>${fileStem()}</title><style>@page{margin:12mm}html,body{margin:0;height:100%}img{display:block;max-width:100%;max-height:100vh;margin:auto;object-fit:contain}</style><img>`);
  doc.close();
  const img = doc.querySelector('img')!;
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('print image failed to load'));
    img.src = url;
  });
  const cleanup = () => {
    URL.revokeObjectURL(url);
    frame.remove();
  };
  frame.contentWindow!.addEventListener('afterprint', cleanup, { once: true });
  frame.contentWindow!.print();
  setTimeout(cleanup, 60_000);
}

export function deleteSelection(editor: Editor): void {
  if (getApp().tool === 'select') editor.tools.select.deleteSelection();
}
