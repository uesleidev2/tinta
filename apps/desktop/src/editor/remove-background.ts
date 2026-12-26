import { blobToBase64, browserSurfaces, getContext, surfaceToBlob } from '@tinta/drawing-engine';
import { createId, createLogger, type Asset, type Rect } from '@tinta/shared';
import type { Translate } from '../i18n/index.js';
import { getApp, pushNotice, setApp } from '../state/store.js';
import type { Editor } from './editor.js';

const log = createLogger('remove-background');

/**
 * Paint 11's "Remove background": a segmentation model runs in a worker on this computer, and the resulting
 * alpha mask is shared as an alpha-mask op, so every peer applies the exact same pixels. Works on the
 * selection (inside its outline) or on the whole active layer.
 */
export async function removeBackground(editor: Editor, t: Translate): Promise<void> {
  if (getApp().backgroundTask) return;
  const ai = await import('../ai/backgroundRemoval.js');
  if (!ai.isBackgroundRemovalSupported()) {
    pushNotice('error', t('notice.removeBgUnsupported'));
    return;
  }
  const doc = editor.doc;
  const selection = getApp().tool === 'select' ? editor.tools.select.region() : null;
  editor.finishTool();
  const rect: Rect = selection?.rect ?? { x: 0, y: 0, width: doc.width, height: doc.height };
  if (rect.width < 1 || rect.height < 1) return;
  const layer = getApp().activeLayer;
  const source = browserSurfaces.create(rect.width, rect.height);
  const sctx = getContext(source);
  sctx.drawImage(editor.activeLayerSurface, -rect.x, -rect.y);
  const pixels = sctx.getImageData(0, 0, rect.width, rect.height);

  setApp({ backgroundTask: { ratio: 0 } });
  try {
    const alpha = await ai.removeBackground(pixels, {
      onProgress: (p) => setApp({ backgroundTask: { ratio: p.phase === 'infer' ? 0.5 + p.ratio / 2 : p.ratio / 2 } }),
    });
    const maskSurface = browserSurfaces.create(rect.width, rect.height);
    const mctx = getContext(maskSurface);
    const image = mctx.createImageData(rect.width, rect.height);
    const out = image.data;
    for (let i = 0; i < alpha.length; i++) {
      out[i * 4] = 255;
      out[i * 4 + 1] = 255;
      out[i * 4 + 2] = 255;
      out[i * 4 + 3] = alpha[i]!;
    }
    mctx.putImageData(image, 0, 0);
    if (selection?.mask) {
      // Only pixels inside the selection outline change: keep full alpha outside it.
      const keep = browserSurfaces.create(rect.width, rect.height);
      const kctx = getContext(keep);
      kctx.fillStyle = '#ffffff';
      kctx.fillRect(0, 0, rect.width, rect.height);
      kctx.globalCompositeOperation = 'destination-out';
      kctx.beginPath();
      for (let i = 0; i < selection.mask.length; i += 2) {
        const x = selection.mask[i]! - rect.x;
        const y = selection.mask[i + 1]! - rect.y;
        if (i === 0) kctx.moveTo(x, y);
        else kctx.lineTo(x, y);
      }
      kctx.closePath();
      kctx.fill('evenodd');
      mctx.drawImage(keep, 0, 0);
    }
    const asset: Asset = {
      id: createId(),
      mime: 'image/png',
      width: rect.width,
      height: rect.height,
      data: await blobToBase64(await surfaceToBlob(maskSurface, 'image/png')),
    };
    await editor.shareAsset(asset);
    editor.submit({ kind: 'alpha-mask', asset: asset.id, rect, layer });
  } catch (error) {
    log.error('background removal failed', error);
    const code = error instanceof ai.BackgroundRemovalError ? error.code : null;
    if (code !== 'aborted') pushNotice('error', code === 'network' ? t('notice.removeBgDownload') : t('notice.removeBgFailed'));
  } finally {
    setApp({ backgroundTask: null });
  }
}
