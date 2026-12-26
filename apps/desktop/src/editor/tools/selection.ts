import { blobToBase64, browserSurfaces, getContext, surfaceToBlob, type Context2D, type Surface } from '@tinta/drawing-engine';
import { createId, createLogger, type Asset, type AssetMime, type QuarterTurn, type Rect } from '@tinta/shared';
import { getApp, setApp } from '../../state/store.js';
import type { Editor } from '../editor.js';
import { setInteraction } from '../interaction.js';
import { boundsOf, clampRectTo, normalizeRect, rectContains, resizeRect, roundRect, type HandleId } from '../geometry.js';
import { cursors } from './cursors.js';
import type { Tool, ToolPointer } from './tool.js';

const log = createLogger('tool:select');
const HANDLE_HIT_PX = 6;
const PREVIEW_INTERVAL_MS = 80;

interface Floating {
  /** Where the pixels were lifted from, or null for pasted images. */
  source: Rect | null;
  mask: number[] | null;
  target: Rect;
  rotation: QuarterTurn;
  flipX: boolean;
  flipY: boolean;
  bitmap: Surface;
  /** Pasted image asset (only when source is null). */
  asset: Asset | null;
  duplicate: boolean;
}

type Drag =
  | { type: 'marquee'; startX: number; startY: number }
  | { type: 'lasso' }
  | { type: 'move'; lastX: number; lastY: number }
  | { type: 'handle'; handle: HandleId; lastX: number; lastY: number };

const PASTE_MIMES: readonly AssetMime[] = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp'];

/** Draws a floating selection's pixels transformed into its target rect: rotate, then flip, then scale. */
export function drawTransformed(ctx: Context2D, bitmap: Surface, target: Rect, rotation: QuarterTurn, flipX: boolean, flipY: boolean): void {
  const quarter = rotation === 90 || rotation === 270;
  const rw = quarter ? bitmap.height : bitmap.width;
  const rh = quarter ? bitmap.width : bitmap.height;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(target.x + target.width / 2, target.y + target.height / 2);
  ctx.scale((target.width / rw) * (flipX ? -1 : 1), (target.height / rh) * (flipY ? -1 : 1));
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
  ctx.restore();
}

function polygonPath(ctx: Context2D, points: number[], dx = 0, dy = 0): void {
  ctx.beginPath();
  for (let i = 0; i < points.length; i += 2) {
    const x = points[i]! + dx;
    const y = points[i + 1]! + dy;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function rectPolygon(r: Rect): number[] {
  return [r.x, r.y, r.x + r.width, r.y, r.x + r.width, r.y + r.height, r.x, r.y + r.height];
}

function signedArea(points: number[]): number {
  let area = 0;
  for (let i = 0; i < points.length; i += 2) {
    const j = (i + 2) % points.length;
    area += points[i]! * points[j + 1]! - points[j]! * points[i + 1]!;
  }
  return area / 2;
}

function reversePolygon(points: number[]): number[] {
  const out: number[] = [];
  for (let i = points.length - 2; i >= 0; i -= 2) out.push(points[i]!, points[i + 1]!);
  return out;
}

function withoutColor(bitmap: Surface, color: string): Surface {
  const out = browserSurfaces.copy(bitmap);
  const ctx = getContext(out);
  const image = ctx.getImageData(0, 0, out.width, out.height);
  const r = parseInt(color.slice(1, 3), 16);
  const g = parseInt(color.slice(3, 5), 16);
  const b = parseInt(color.slice(5, 7), 16);
  const d = image.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i] === r && d[i + 1] === g && d[i + 2] === b) d[i + 3] = 0;
  }
  ctx.putImageData(image, 0, 0);
  return out;
}

/** Rectangle and free-form selection: marquee, lift, move, resize, rotate/flip, delete, clipboard, paste. */
export class SelectTool implements Tool {
  readonly id = 'select' as const;
  private selectionId = '';
  private rect: Rect | null = null;
  private mask: number[] | null = null;
  private floating: Floating | null = null;
  private drag: Drag | null = null;
  private lasso: number[] = [];
  private transparentCache: { source: Surface; color: string; result: Surface } | null = null;
  private previewTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly editor: Editor) {}

  cursor(): string {
    return cursors.crosshair;
  }

  get hasSelection(): boolean {
    return this.rect !== null;
  }

  hasPendingWork(): boolean {
    return this.floating !== null;
  }

  // ---- pointer -----------------------------------------------------------------------------

  down(p: ToolPointer): void {
    if (p.button !== 0 && p.button !== 2) return;
    if (p.button === 2 && this.rect && rectContains(this.rect, p.x, p.y)) return;
    if (this.rect) {
      const handle = this.hitHandle(p.x, p.y);
      if (handle) {
        this.lift(p.ctrl);
        this.drag = { type: 'handle', handle, lastX: p.x, lastY: p.y };
        return;
      }
      if (rectContains(this.rect, p.x, p.y)) {
        this.lift(p.ctrl);
        this.drag = { type: 'move', lastX: p.x, lastY: p.y };
        return;
      }
      this.finish();
    }
    this.selectionId = createId();
    if (getApp().selectionMode === 'free-form') {
      this.lasso = [p.x, p.y];
      this.drag = { type: 'lasso' };
      setInteraction({ lasso: [...this.lasso] });
    } else {
      const x = Math.round(p.x);
      const y = Math.round(p.y);
      this.drag = { type: 'marquee', startX: x, startY: y };
      this.setRect({ x, y, width: 0, height: 0 }, null);
    }
  }

  move(p: ToolPointer): void {
    const drag = this.drag;
    if (!drag) return;
    switch (drag.type) {
      case 'marquee': {
        let x = Math.round(p.x);
        let y = Math.round(p.y);
        if (p.shift) {
          const side = Math.max(Math.abs(x - drag.startX), Math.abs(y - drag.startY));
          x = drag.startX + Math.sign(x - drag.startX || 1) * side;
          y = drag.startY + Math.sign(y - drag.startY || 1) * side;
        }
        this.setRect(normalizeRect(drag.startX, drag.startY, x, y), null);
        break;
      }
      case 'lasso': {
        const samples = p.coalesced.length > 0 ? p.coalesced : [p.x, p.y];
        for (const n of samples) this.lasso.push(Math.round(n * 10) / 10);
        setInteraction({ lasso: [...this.lasso] });
        break;
      }
      case 'move': {
        const f = this.floating;
        if (!f) return;
        const dx = Math.round(p.x - drag.lastX);
        const dy = Math.round(p.y - drag.lastY);
        if (dx === 0 && dy === 0) return;
        this.drag = { ...drag, lastX: drag.lastX + dx, lastY: drag.lastY + dy };
        f.target = { ...f.target, x: f.target.x + dx, y: f.target.y + dy };
        this.syncFloating();
        break;
      }
      case 'handle': {
        const f = this.floating;
        if (!f) return;
        const dx = p.x - drag.lastX;
        const dy = p.y - drag.lastY;
        this.drag = { ...drag, lastX: p.x, lastY: p.y };
        f.target = resizeRect(f.target, drag.handle, dx, dy, p.shift);
        this.syncFloating();
        break;
      }
    }
  }

  up(): void {
    const drag = this.drag;
    this.drag = null;
    if (!drag) return;
    if (drag.type === 'marquee') {
      const doc = this.editor.doc;
      const clamped = this.rect ? clampRectTo(this.rect, doc.width, doc.height) : null;
      if (!clamped || clamped.width < 1 || clamped.height < 1) this.clear();
      else this.setRect(clamped, null);
    } else if (drag.type === 'lasso') {
      setInteraction({ lasso: null });
      const doc = this.editor.doc;
      const bounds = this.lasso.length >= 6 ? clampRectTo(boundsOf(this.lasso), doc.width, doc.height) : null;
      if (!bounds) this.clear();
      else this.setRect(bounds, this.lasso);
      this.lasso = [];
    } else if (this.floating) {
      this.floating.target = roundRect(this.floating.target);
      this.syncFloating();
    }
  }

  key(e: KeyboardEvent): boolean {
    if (!this.rect) return false;
    if (e.key === 'Escape' || e.key === 'Enter') {
      this.finish();
      return true;
    }
    if (e.key === 'Delete') {
      this.deleteSelection();
      return true;
    }
    const step = e.shiftKey ? 10 : 1;
    const nudge: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const d = nudge[e.key];
    if (d) {
      this.lift(false);
      const f = this.floating;
      if (f) {
        f.target = { ...f.target, x: f.target.x + d[0], y: f.target.y + d[1] };
        this.syncFloating();
      }
      return true;
    }
    return false;
  }

  settingsChanged(): void {
    if (this.floating) this.syncFloating();
  }

  // ---- lifecycle -----------------------------------------------------------------------------

  finish(): void {
    if (this.drag) this.up();
    this.commitFloating();
    this.clear();
  }

  cancel(): boolean {
    if (!this.rect) return false;
    // Undo while a selection exists drops the selection without applying a move, like Paint.
    this.floating = null;
    this.clear();
    return true;
  }

  selectAll(): void {
    this.finish();
    const doc = this.editor.doc;
    this.selectionId = createId();
    this.setRect({ x: 0, y: 0, width: doc.width, height: doc.height }, null);
  }

  /** The selected area (after commiting any move) and its outline, or null. */
  region(): { rect: Rect; mask: number[] | null } | null {
    if (!this.rect) return null;
    const floating = this.floating;
    const rect = roundRect(floating ? floating.target : this.rect);
    const mask = floating ? null : this.mask;
    const doc = this.editor.doc;
    const area = clampRectTo(rect, doc.width, doc.height);
    return area && area.width >= 1 && area.height >= 1 ? { rect: area, mask } : null;
  }

  /**
   * Selects everything except the current selection: one polygon tracing the canvas edge and then the old
   * outline in the opposite direction, so it reads as a hole under both even-odd and nonzero filling.
   */
  invertSelection(): void {
    if (!this.rect) return;
    const doc = this.editor.doc;
    const inner = this.mask ?? rectPolygon(roundRect(this.rect));
    this.finish();
    const outer = [0, 0, doc.width, 0, doc.width, doc.height, 0, doc.height];
    const hole = signedArea(inner) > 0 ? reversePolygon(inner) : inner;
    this.selectionId = createId();
    this.setRect({ x: 0, y: 0, width: doc.width, height: doc.height }, [...outer, 0, 0, ...hole, hole[0]!, hole[1]!]);
  }

  /** Inverts the colors of the selection, or of the whole picture when nothing is selected (Ctrl+Shift+I). */
  async invertColors(): Promise<void> {
    const doc = this.editor.doc;
    const hadSelection = this.rect !== null;
    const rect = this.rect ? roundRect(this.floating ? this.floating.target : this.rect) : { x: 0, y: 0, width: doc.width, height: doc.height };
    const mask = this.floating ? null : this.mask;
    this.finish();
    const area = clampRectTo(rect, doc.width, doc.height);
    if (!area || area.width < 1 || area.height < 1) return;
    const out = browserSurfaces.create(area.width, area.height);
    const ctx = getContext(out);
    if (mask) {
      polygonPath(ctx, mask, -area.x, -area.y);
      ctx.clip('evenodd');
    }
    ctx.drawImage(this.editor.activeLayerSurface, -area.x, -area.y);
    const image = ctx.getImageData(0, 0, area.width, area.height);
    const d = image.data;
    for (let i = 0; i < d.length; i += 4) {
      d[i] = 255 - d[i]!;
      d[i + 1] = 255 - d[i + 1]!;
      d[i + 2] = 255 - d[i + 2]!;
    }
    ctx.putImageData(image, 0, 0);
    const asset: Asset = { id: createId(), mime: 'image/png', width: area.width, height: area.height, data: await blobToBase64(await surfaceToBlob(out, 'image/png')) };
    const drawer = (c: Context2D) => c.drawImage(out, area.x, area.y);
    const id = createId();
    this.editor.overlay.addPending(id, drawer);
    await this.editor.shareAsset(asset);
    this.editor.submit({ kind: 'image', asset: asset.id, rect: area, rotation: 0, flipX: false, flipY: false, transparentColor: null }, { id, pending: drawer });
    if (hadSelection) {
      this.selectionId = createId();
      this.setRect(area, mask);
    }
  }

  deleteSelection(): void {
    if (!this.rect) return;
    const secondary = getApp().secondary;
    const f = this.floating;
    if (f) {
      if (f.source && !f.duplicate) this.editor.submit({ kind: 'erase-region', rect: f.source, mask: f.mask, color: secondary });
    } else {
      this.editor.submit({ kind: 'erase-region', rect: this.rect, mask: this.mask, color: secondary });
    }
    this.floating = null;
    this.clear();
  }

  /** Bounding rect to crop to, committing any floating pixels first. */
  takeCropRect(): Rect | null {
    if (!this.rect) return null;
    const rect = roundRect(this.floating ? this.floating.target : this.rect);
    this.finish();
    return rect;
  }

  rotate(turn: 90 | 180 | 270): void {
    this.lift(false);
    const f = this.floating;
    if (!f) return;
    f.rotation = ((f.rotation + turn) % 360) as QuarterTurn;
    if (turn !== 180) {
      const cx = f.target.x + f.target.width / 2;
      const cy = f.target.y + f.target.height / 2;
      f.target = roundRect({ x: cx - f.target.height / 2, y: cy - f.target.width / 2, width: f.target.height, height: f.target.width });
    }
    this.syncFloating();
  }

  flip(horizontal: boolean): void {
    this.lift(false);
    const f = this.floating;
    if (!f) return;
    if (horizontal) f.flipX = !f.flipX;
    else f.flipY = !f.flipY;
    this.syncFloating();
  }

  /** PNG of what the selection currently shows (for copy/cut). */
  async toBlob(): Promise<Blob | null> {
    const rect = this.rect;
    if (!rect) return null;
    const f = this.floating;
    const out = browserSurfaces.create(Math.max(1, Math.round(f ? f.target.width : rect.width)), Math.max(1, Math.round(f ? f.target.height : rect.height)));
    const ctx = getContext(out);
    if (f) {
      drawTransformed(ctx, f.bitmap, { x: 0, y: 0, width: out.width, height: out.height }, f.rotation, f.flipX, f.flipY);
    } else {
      if (this.mask) {
        polygonPath(ctx, this.mask, -rect.x, -rect.y);
        ctx.clip('evenodd');
      }
      ctx.drawImage(this.editor.activeLayerSurface, -rect.x, -rect.y);
    }
    return surfaceToBlob(out, 'image/png');
  }

  /** Places an image as a floating selection at (x, y). */
  async paste(image: ImageBitmap, original: Blob | null, x: number, y: number): Promise<void> {
    this.finish();
    const bitmap = browserSurfaces.create(image.width, image.height);
    getContext(bitmap).drawImage(image, 0, 0);
    let data: string;
    let mime: AssetMime;
    if (original && (PASTE_MIMES as readonly string[]).includes(original.type)) {
      data = await blobToBase64(original);
      mime = original.type as AssetMime;
    } else {
      data = await blobToBase64(await surfaceToBlob(bitmap, 'image/png'));
      mime = 'image/png';
    }
    const asset: Asset = { id: createId(), mime, width: image.width, height: image.height, data };
    this.selectionId = createId();
    this.floating = {
      source: null,
      mask: null,
      target: { x, y, width: image.width, height: image.height },
      rotation: 0,
      flipX: false,
      flipY: false,
      bitmap,
      asset,
      duplicate: false,
    };
    this.syncFloating();
  }

  // ---- internals -----------------------------------------------------------------------------

  private lift(duplicate: boolean): void {
    if (this.floating || !this.rect) return;
    const source = roundRect(this.rect);
    const bitmap = browserSurfaces.create(source.width, source.height);
    const ctx = getContext(bitmap);
    if (this.mask) {
      polygonPath(ctx, this.mask, -source.x, -source.y);
      ctx.clip('evenodd');
    }
    ctx.drawImage(this.editor.activeLayerSurface, -source.x, -source.y);
    this.floating = { source, mask: this.mask, target: { ...source }, rotation: 0, flipX: false, flipY: false, bitmap, asset: null, duplicate };
    this.syncFloating();
  }

  private displayBitmap(f: Floating): Surface {
    const state = getApp();
    if (!state.transparentSelection) return f.bitmap;
    const cache = this.transparentCache;
    if (cache && cache.source === f.bitmap && cache.color === state.secondary) return cache.result;
    const result = withoutColor(f.bitmap, state.secondary);
    this.transparentCache = { source: f.bitmap, color: state.secondary, result };
    return result;
  }

  private floatingDrawer(f: Floating, vacateColor: string | null) {
    const bitmap = this.displayBitmap(f);
    const snapshot = { ...f, target: { ...f.target } };
    const clear = this.editor.onUpperLayer;
    return (ctx: Context2D) => {
      if (snapshot.source && vacateColor) {
        ctx.fillStyle = vacateColor;
        if (clear) ctx.globalCompositeOperation = 'destination-out';
        if (snapshot.mask) {
          polygonPath(ctx, snapshot.mask);
          ctx.fill('evenodd');
        } else {
          ctx.fillRect(snapshot.source.x, snapshot.source.y, snapshot.source.width, snapshot.source.height);
        }
        ctx.globalCompositeOperation = 'source-over';
      }
      drawTransformed(ctx, bitmap, snapshot.target, snapshot.rotation, snapshot.flipX, snapshot.flipY);
    };
  }

  private syncFloating(): void {
    const f = this.floating;
    if (!f) return;
    const vacate = f.duplicate ? null : getApp().secondary;
    this.editor.overlay.setLocal(this.floatingDrawer(f, vacate));
    this.rect = f.target;
    this.publish();
    this.editor.notifyToolStateChanged();
  }

  private setRect(rect: Rect, mask: number[] | null): void {
    this.rect = rect;
    this.mask = mask;
    this.publish();
  }

  private publish(): void {
    const rect = this.rect;
    if (!rect) return;
    const f = this.floating;
    let outline: number[] | null = null;
    if (this.mask && f?.source && f.rotation === 0) {
      const sx = f.target.width / f.source.width;
      const sy = f.target.height / f.source.height;
      outline = this.mask.map((n, i) =>
        i % 2 === 0 ? f.target.x + (n - f.source!.x) * sx : f.target.y + (n - f.source!.y) * sy,
      );
    } else if (this.mask && !f) {
      outline = this.mask;
    }
    setInteraction({ selection: { rect, outline, floating: f !== null } });
    setApp({ selectionSize: { width: Math.round(rect.width), height: Math.round(rect.height) }, hasSelection: true });
    this.schedulePreview();
  }

  private schedulePreview(): void {
    if (this.previewTimer !== null) return;
    this.previewTimer = setTimeout(() => {
      this.previewTimer = null;
      if (this.rect) this.editor.session.sendPreview({ type: 'region', id: this.selectionId, rect: roundRect(this.rect) });
    }, PREVIEW_INTERVAL_MS);
  }

  private commitFloating(): void {
    const f = this.floating;
    if (!f) return;
    this.floating = null;
    const state = getApp();
    const transparentColor = state.transparentSelection ? state.secondary : null;
    const target = roundRect(f.target);
    if (f.asset) {
      const asset = f.asset;
      const id = this.selectionId;
      const drawer = this.floatingDrawer({ ...f, target }, null);
      this.editor.overlay.addPending(id, drawer);
      void this.editor.shareAsset(asset).then(() => {
        this.editor.submit(
          { kind: 'image', asset: asset.id, rect: target, rotation: f.rotation, flipX: f.flipX, flipY: f.flipY, transparentColor },
          { id, pending: drawer },
        );
      }, (error: unknown) => {
        this.editor.overlay.removePending(id);
        log.error('could not share pasted image', error);
      });
      return;
    }
    const source = f.source!;
    const unchanged =
      target.x === source.x && target.y === source.y && target.width === source.width && target.height === source.height &&
      f.rotation === 0 && !f.flipX && !f.flipY && !f.duplicate;
    if (unchanged) return;
    const vacateColor = f.duplicate ? null : state.secondary;
    this.editor.submit(
      { kind: 'selection', source, mask: f.mask, target, rotation: f.rotation, flipX: f.flipX, flipY: f.flipY, vacateColor, transparentColor },
      { id: this.selectionId, pending: this.floatingDrawer({ ...f, target }, vacateColor) },
    );
  }

  private clear(): void {
    if (this.previewTimer !== null) clearTimeout(this.previewTimer);
    this.previewTimer = null;
    if (this.rect && this.selectionId) this.editor.session.sendPreview({ type: 'end', id: this.selectionId });
    this.rect = null;
    this.mask = null;
    this.floating = null;
    this.transparentCache = null;
    this.editor.overlay.setLocal(null);
    setInteraction({ selection: null, lasso: null });
    setApp({ selectionSize: null, hasSelection: false });
    this.editor.notifyToolStateChanged();
  }

  private hitHandle(x: number, y: number): HandleId | null {
    const rect = this.rect;
    if (!rect) return null;
    const r = HANDLE_HIT_PX / getApp().zoom;
    const xs = { w: rect.x, c: rect.x + rect.width / 2, e: rect.x + rect.width };
    const ys = { n: rect.y, c: rect.y + rect.height / 2, s: rect.y + rect.height };
    const candidates: Array<[HandleId, number, number]> = [
      ['nw', xs.w, ys.n], ['n', xs.c, ys.n], ['ne', xs.e, ys.n], ['e', xs.e, ys.c],
      ['se', xs.e, ys.s], ['s', xs.c, ys.s], ['sw', xs.w, ys.s], ['w', xs.w, ys.c],
    ];
    for (const [id, hx, hy] of candidates) if (Math.abs(x - hx) <= r && Math.abs(y - hy) <= r) return id;
    return null;
  }
}
