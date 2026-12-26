import { invoke } from '@tauri-apps/api/core';
import type { Translate } from '../i18n/index.js';
import { pushNotice } from '../state/store.js';
import type { Editor } from '../editor/editor.js';
import { exportBlob } from '../editor/actions.js';
import { COMMAND } from './native.js';

export type WallpaperStyle = 'fill' | 'tile' | 'center';

export const WALLPAPER_STYLES: WallpaperStyle[] = ['fill', 'tile', 'center'];

/** Paint's "Set as desktop background": the flattened picture as a BMP, placed by Windows. */
export async function setWallpaper(editor: Editor, t: Translate, style: WallpaperStyle): Promise<void> {
  const blob = await exportBlob(editor, 'bmp');
  await invoke(COMMAND.setWallpaper, new Uint8Array(await blob.arrayBuffer()), { headers: { 'x-tinta-style': style } });
  pushNotice('success', t('platform.wallpaperSet'), 2500);
}
