/** Dev-only harness for the background-removal engine; not part of the app bundle. */
import {
  BackgroundRemovalError,
  disposeBackgroundRemoval,
  isBackgroundRemovalSupported,
  removeBackgroundDetailed,
  type Backend,
  type BackgroundRemovalResult,
} from './backgroundRemoval';

export interface CheckConfig {
  backend?: 'auto' | Backend;
  refine?: boolean;
  photos?: boolean;
}

interface CaseReport {
  name: string;
  width: number;
  height: number;
  ms: number;
  iou?: number;
  backend: Backend;
  model: string;
  inferMs: number;
  preprocessMs: number;
  postprocessMs: number;
  maskPng: string;
  cutoutPng: string;
}

export interface CheckReport {
  supported: boolean;
  webgpuAdapter: string | null;
  crossOriginIsolated: boolean;
  cold: { ms: number; load: BackgroundRemovalResult['load'] };
  warm: { ms: number };
  restart: { ms: number; load: BackgroundRemovalResult['load'] };
  deterministic: boolean;
  cases: CaseReport[];
  errors: string[];
}

const PHOTOS: ReadonlyArray<{ name: string; url: string }> = [
  // Public domain (Wikimedia Commons: File:Golden_Retriever_Dukedestiny01_drvd.jpg)
  { name: 'photo-dog-pd', url: 'https://upload.wikimedia.org/wikipedia/commons/b/bd/Golden_Retriever_Dukedestiny01_drvd.jpg' },
  // CC0 (Wikimedia Commons: File:Tabby_cat_with_blue_eyes-3336579.jpg), full 2877x3456 to exercise large inputs
  { name: 'photo-cat-cc0-large', url: 'https://upload.wikimedia.org/wikipedia/commons/c/c7/Tabby_cat_with_blue_eyes-3336579.jpg' },
];

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })!];
}

function syntheticDisc(): { image: ImageData; truth: Uint8Array } {
  const w = 768;
  const h = 512;
  const [, ctx] = canvas(w, h);
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#1d4f91');
  g.addColorStop(1, '#3b7dd8');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  const cx = 384;
  const cy = 256;
  const r = 160;
  const rg = ctx.createRadialGradient(cx - 50, cy - 60, 20, cx, cy, r);
  rg.addColorStop(0, '#ffd27a');
  rg.addColorStop(1, '#e8701a');
  ctx.fillStyle = rg;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  const truth = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) truth[y * w + x] = (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r ? 1 : 0;
  }
  return { image: ctx.getImageData(0, 0, w, h), truth };
}

function syntheticDrawing(): { image: ImageData; truth: Uint8Array } {
  const w = 640;
  const h = 480;
  const star = (ctx: CanvasRenderingContext2D): void => {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (Math.PI / 5) * i - Math.PI / 2;
      const rad = i % 2 === 0 ? 190 : 80;
      ctx.lineTo(320 + rad * Math.cos(a), 250 + rad * Math.sin(a));
    }
    ctx.closePath();
  };
  const [, ctx] = canvas(w, h);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  star(ctx);
  ctx.fillStyle = '#ffcc00';
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#111111';
  ctx.stroke();
  const [, mctx] = canvas(w, h);
  star(mctx);
  mctx.fillStyle = '#fff';
  mctx.fill();
  mctx.lineWidth = 8;
  mctx.lineJoin = 'round';
  mctx.strokeStyle = '#fff';
  mctx.stroke();
  const md = mctx.getImageData(0, 0, w, h).data;
  const truth = new Uint8Array(w * h);
  for (let i = 0; i < truth.length; i++) truth[i] = md[i * 4 + 3]! >= 128 ? 1 : 0;
  return { image: ctx.getImageData(0, 0, w, h), truth };
}

async function loadPhoto(url: string): Promise<ImageData> {
  const res = await fetch(url, { mode: 'cors' });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const bmp = await createImageBitmap(await res.blob());
  const [, ctx] = canvas(bmp.width, bmp.height);
  ctx.drawImage(bmp, 0, 0);
  return ctx.getImageData(0, 0, bmp.width, bmp.height);
}

function iou(mask: Uint8ClampedArray, truth: Uint8Array): number {
  let inter = 0;
  let union = 0;
  for (let i = 0; i < truth.length; i++) {
    const p = mask[i]! >= 128;
    const t = truth[i] === 1;
    if (p && t) inter++;
    if (p || t) union++;
  }
  return union === 0 ? 1 : inter / union;
}

function png(w: number, h: number, fill: (d: Uint8ClampedArray) => void): string {
  const [c, ctx] = canvas(w, h);
  const img = ctx.createImageData(w, h);
  fill(img.data);
  ctx.putImageData(img, 0, 0);
  return c.toDataURL('image/png');
}

function maskPng(mask: Uint8ClampedArray, w: number, h: number): string {
  return png(w, h, (d) => {
    for (let i = 0; i < mask.length; i++) {
      d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = mask[i]!;
      d[i * 4 + 3] = 255;
    }
  });
}

function cutoutPng(image: ImageData, mask: Uint8ClampedArray): string {
  return png(image.width, image.height, (d) => {
    d.set(image.data);
    for (let i = 0; i < mask.length; i++) d[i * 4 + 3] = (d[i * 4 + 3]! * mask[i]!) / 255;
  });
}

async function timed(image: ImageData, cfg: CheckConfig): Promise<{ ms: number; result: BackgroundRemovalResult }> {
  const t0 = performance.now();
  const result = await removeBackgroundDetailed(image, { backend: cfg.backend, refine: cfg.refine });
  return { ms: performance.now() - t0, result };
}

function toCase(name: string, image: ImageData, ms: number, r: BackgroundRemovalResult, truth?: Uint8Array): CaseReport {
  return {
    name,
    width: image.width,
    height: image.height,
    ms,
    iou: truth ? iou(r.mask, truth) : undefined,
    backend: r.run.backend,
    model: r.run.model,
    inferMs: r.run.inferMs,
    preprocessMs: r.run.preprocessMs,
    postprocessMs: r.run.postprocessMs,
    maskPng: maskPng(r.mask, image.width, image.height),
    cutoutPng: cutoutPng(image, r.mask),
  };
}

async function adapterInfo(): Promise<string | null> {
  try {
    const a = await navigator.gpu?.requestAdapter();
    if (!a) return null;
    const i = a.info;
    return [i.vendor, i.architecture, i.device, i.description].filter(Boolean).join(' / ') || 'adapter (no info)';
  } catch {
    return null;
  }
}

export async function runCheck(cfg: CheckConfig = {}): Promise<CheckReport> {
  const errors: string[] = [];
  const disc = syntheticDisc();
  const cold = await timed(disc.image, cfg);
  const warm = await timed(disc.image, cfg);
  disposeBackgroundRemoval();
  const restart = await timed(disc.image, cfg);
  const deterministic =
    cold.result.mask.length === warm.result.mask.length &&
    cold.result.mask.every((v, i) => v === warm.result.mask[i] && v === restart.result.mask[i]);
  const cases: CaseReport[] = [toCase('synthetic-disc', disc.image, warm.ms, warm.result, disc.truth)];
  const drawing = syntheticDrawing();
  const d = await timed(drawing.image, cfg);
  cases.push(toCase('synthetic-drawing', drawing.image, d.ms, d.result, drawing.truth));
  if (cfg.photos !== false) {
    for (const p of PHOTOS) {
      try {
        const image = await loadPhoto(p.url);
        const r = await timed(image, cfg);
        cases.push(toCase(p.name, image, r.ms, r.result));
      } catch (err) {
        errors.push(`${p.name}: ${String(err)}`);
      }
    }
  }
  return {
    supported: isBackgroundRemovalSupported(),
    webgpuAdapter: await adapterInfo(),
    crossOriginIsolated: self.crossOriginIsolated,
    cold: { ms: cold.ms, load: cold.result.load },
    warm: { ms: warm.ms },
    restart: { ms: restart.ms, load: restart.result.load },
    deterministic,
    cases,
    errors,
  };
}

export async function runErrorChecks(cfg: CheckConfig = {}): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const { image } = syntheticDisc();
  const code = async (p: Promise<unknown>): Promise<string> =>
    p.then(
      () => 'ok',
      (e: unknown) => (e instanceof BackgroundRemovalError ? `${e.name}/${e.code}` : `unexpected ${String(e)}`),
    );
  const pre = new AbortController();
  pre.abort();
  out.preAborted = await code(removeBackgroundDetailed(image, { backend: cfg.backend, signal: pre.signal }));
  disposeBackgroundRemoval();
  await caches.delete('tinta-ai-models-v1');
  const mid = new AbortController();
  const during = removeBackgroundDetailed(image, {
    backend: cfg.backend,
    signal: mid.signal,
    onProgress: (p) => {
      if (p.phase === 'download' && p.ratio > 0.05) mid.abort();
    },
  });
  out.abortDuringDownload = await code(during);
  const infer = new AbortController();
  const inferring = removeBackgroundDetailed(image, {
    backend: cfg.backend,
    signal: infer.signal,
    onProgress: (p) => {
      if (p.phase === 'infer') infer.abort();
    },
  });
  out.abortDuringInfer = await code(inferring);
  out.afterAbort = await code(removeBackgroundDetailed(image, { backend: cfg.backend }));
  out.invalidInput = await code(removeBackgroundDetailed({ width: 2, height: 2, data: new Uint8ClampedArray(4) } as ImageData));
  return out;
}

export async function runOfflineCheck(cfg: CheckConfig = {}): Promise<string> {
  disposeBackgroundRemoval();
  await caches.delete('tinta-ai-models-v1');
  return removeBackgroundDetailed(syntheticDisc().image, { backend: cfg.backend }).then(
    () => 'ok',
    (e: unknown) => (e instanceof BackgroundRemovalError ? `${e.name}/${e.code}: ${e.message}` : `unexpected ${String(e)}`),
  );
}

Object.assign(window, { runCheck, runErrorChecks, runOfflineCheck });

document.getElementById('run')?.addEventListener('click', () => {
  const log = document.getElementById('log')!;
  const out = document.getElementById('out')!;
  log.textContent = 'running…';
  runCheck().then(
    (report) => {
      log.textContent = JSON.stringify(report, (k, v: unknown) => (k.endsWith('Png') ? '[png]' : v), 2);
      for (const c of report.cases) {
        for (const src of [c.cutoutPng, c.maskPng]) {
          const img = document.createElement('img');
          img.src = src;
          img.title = c.name;
          out.append(img);
        }
      }
    },
    (err: unknown) => {
      log.textContent = String(err);
    },
  );
});
