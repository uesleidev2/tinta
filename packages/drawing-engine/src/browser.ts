import type { Asset } from '@tinta/shared';
import { AssetStore, type DecodedImage } from './document/assets.js';
import { getContext, PaintDocument, type DocumentDeps, type ImageCodec, type SurfaceProvider } from './document/document.js';
import { renderCanvasOp, renderOp } from './render/index.js';
import type { Surface } from './render/types.js';

export const browserSurfaces: SurfaceProvider = {
  create(width, height) {
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  },
  copy(source) {
    const surface = browserSurfaces.create(source.width, source.height);
    getContext(surface).drawImage(source, 0, 0);
    return surface;
  },
  copyRect(source, rect) {
    const surface = browserSurfaces.create(rect.width, rect.height);
    getContext(surface).drawImage(source, rect.x, rect.y, rect.width, rect.height, 0, 0, rect.width, rect.height);
    return surface;
  },
  restoreRect(target, saved, rect) {
    const ctx = getContext(target);
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(rect.x, rect.y, rect.width, rect.height);
    ctx.drawImage(saved, rect.x, rect.y);
    ctx.restore();
  },
  fill(surface, color) {
    const ctx = getContext(surface);
    ctx.save();
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, surface.width, surface.height);
    ctx.restore();
  },
};

export async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

export function base64ToBlob(base64: string, type: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type });
}

export async function surfaceToBlob(surface: Surface, type = 'image/png', quality?: number): Promise<Blob> {
  if (typeof OffscreenCanvas !== 'undefined' && surface instanceof OffscreenCanvas) {
    return surface.convertToBlob(quality === undefined ? { type } : { type, quality });
  }
  const canvas = surface as HTMLCanvasElement;
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('canvas encoding failed'))), type, quality);
  });
}

export async function imageToSurface(image: CanvasImageSource & { width: number; height: number }): Promise<Surface> {
  const surface = browserSurfaces.create(image.width, image.height);
  getContext(surface).drawImage(image, 0, 0);
  return surface;
}

export const browserCodec: ImageCodec = {
  async encodePng(surface) {
    return blobToBase64(await surfaceToBlob(surface, 'image/png'));
  },
  async decodePng(base64) {
    const bitmap = await createImageBitmap(base64ToBlob(base64, 'image/png'));
    try {
      return await imageToSurface(bitmap);
    } finally {
      bitmap.close();
    }
  },
};

export function decodeAsset(asset: Asset): Promise<DecodedImage> {
  return createImageBitmap(base64ToBlob(asset.data, asset.mime));
}

export function createBrowserDeps(): DocumentDeps {
  return {
    rasterizer: { renderOp, renderCanvasOp },
    surfaces: browserSurfaces,
    codec: browserCodec,
    assets: new AssetStore(decodeAsset),
  };
}

export function createBrowserDocument(width: number, height: number, background = '#ffffff'): PaintDocument {
  return PaintDocument.blank(createBrowserDeps(), width, height, background);
}
