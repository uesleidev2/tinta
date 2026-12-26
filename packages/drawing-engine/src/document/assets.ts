import { createLogger, type Asset, type AssetId } from '@tinta/shared';

const log = createLogger('engine:assets');

export type DecodedImage = CanvasImageSource & { width: number; height: number };
export type ImageDecoder = (asset: Asset) => Promise<DecodedImage>;

interface Entry {
  asset: Asset;
  image: DecodedImage | null;
  ready: Promise<void>;
}

/** Raw assets (for sync) plus their decoded bitmaps (for rasterizing). */
export class AssetStore {
  private readonly entries = new Map<AssetId, Entry>();

  constructor(private readonly decode: ImageDecoder) {}

  add(asset: Asset): Promise<void> {
    const existing = this.entries.get(asset.id);
    if (existing) return existing.ready;
    const entry: Entry = { asset, image: null, ready: Promise.resolve() };
    entry.ready = this.decode(asset).then(
      (image) => {
        entry.image = image;
      },
      (error: unknown) => {
        log.error(`failed to decode asset ${asset.id}`, error);
      },
    );
    this.entries.set(asset.id, entry);
    return entry.ready;
  }

  has(id: AssetId): boolean {
    return this.entries.has(id);
  }

  get(id: AssetId): Asset | null {
    return this.entries.get(id)?.asset ?? null;
  }

  image(id: AssetId): DecodedImage | null {
    return this.entries.get(id)?.image ?? null;
  }

  /** Resolves when the asset is decoded (or failed to decode). Resolves immediately for unknown ids. */
  whenReady(id: AssetId): Promise<void> {
    return this.entries.get(id)?.ready ?? Promise.resolve();
  }

  delete(ids: Iterable<AssetId>): void {
    for (const id of ids) {
      const entry = this.entries.get(id);
      if (entry?.image && 'close' in entry.image && typeof entry.image.close === 'function') entry.image.close();
      this.entries.delete(id);
    }
  }

  clear(): void {
    this.delete([...this.entries.keys()]);
  }
}
