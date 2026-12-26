import {
  BackgroundRemovalAbortError,
  BackgroundRemovalError,
  BackgroundRemovalUnsupportedError,
  InferenceError,
  ModelDownloadError,
  deserializeError,
} from './errors';
import type { Backend, FromWorker, LoadInfo, Phase, RunInfo, ToWorker } from './protocol';

export {
  BackgroundRemovalAbortError,
  BackgroundRemovalError,
  BackgroundRemovalUnsupportedError,
  InferenceError,
  ModelDownloadError,
  type BackgroundRemovalErrorCode,
} from './errors';
export type { Backend, LoadInfo, RunInfo } from './protocol';

export interface BackgroundRemovalProgress {
  phase: Phase;
  /** 0..1 within the phase. */
  ratio: number;
}

export interface BackgroundRemovalOptions {
  signal?: AbortSignal;
  onProgress?: (p: BackgroundRemovalProgress) => void;
  /** 'auto' (default) tries WebGPU and falls back to WASM when WebGPU is missing or fails to start. */
  backend?: 'auto' | Backend;
}

export interface RemoveBackgroundOptions extends BackgroundRemovalOptions {
  /** Snap mask edges to the image with a guided filter (default true). */
  refine?: boolean;
}

export interface BackgroundRemovalResult {
  /** Foreground alpha, 0..255, one byte per pixel (width * height). */
  mask: Uint8ClampedArray;
  load: LoadInfo;
  run: RunInfo;
}

interface Pending {
  resolve: (msg: FromWorker) => void;
  reject: (err: Error) => void;
  onProgress: ((p: BackgroundRemovalProgress) => void) | undefined;
}

interface Client {
  worker: Worker;
  pending: Map<number, Pending>;
}

const clients = new Map<Backend, Client>();
let nextId = 0;
let autoBackend: Backend | null = null;

const SIMD_PROBE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);

/** True when this browser can run the WASM backend (Web Workers + WebAssembly SIMD); WebGPU is optional. */
export function isBackgroundRemovalSupported(): boolean {
  try {
    return typeof Worker === 'function' && typeof WebAssembly === 'object' && WebAssembly.validate(SIMD_PROBE);
  } catch {
    return false;
  }
}

/** Starts the worker and downloads/initializes the model so the first {@link removeBackground} call is fast. */
export async function preloadBackgroundRemoval(opts: BackgroundRemovalOptions = {}): Promise<LoadInfo> {
  return withBackend(opts, async (backend) => {
    const reply = await request(backend, { type: 'load', id: 0 }, [], opts);
    if (reply.type !== 'loaded') throw new InferenceError('Unexpected worker reply');
    return reply.info;
  });
}

/** Computes a per-pixel foreground alpha mask (0..255, length width*height) for `image` inside a Web Worker. */
export async function removeBackground(image: ImageData, opts?: RemoveBackgroundOptions): Promise<Uint8ClampedArray> {
  return (await removeBackgroundDetailed(image, opts)).mask;
}

/** {@link removeBackground} plus the backend, model, download and timing details of the run. */
export async function removeBackgroundDetailed(image: ImageData, opts: RemoveBackgroundOptions = {}): Promise<BackgroundRemovalResult> {
  const { width, height, data } = image;
  if (!(width > 0 && height > 0) || data.length !== width * height * 4) {
    throw new BackgroundRemovalError('invalid-input', 'Expected a non-empty RGBA ImageData');
  }
  return withBackend(opts, async (backend) => {
    const pixels = data.slice().buffer;
    const msg: ToWorker = { type: 'run', id: 0, width, height, pixels, refine: opts.refine ?? true };
    const reply = await request(backend, msg, [pixels], opts);
    if (reply.type !== 'result') throw new InferenceError('Unexpected worker reply');
    return { mask: new Uint8ClampedArray(reply.mask), load: reply.load, run: reply.run };
  });
}

/** Terminates the workers, releasing the model and GPU memory; the next call starts over (from the Cache API). */
export function disposeBackgroundRemoval(): void {
  for (const backend of [...clients.keys()]) dropClient(backend, new BackgroundRemovalAbortError('Background removal was disposed'));
}

async function withBackend<T>(opts: BackgroundRemovalOptions, task: (backend: Backend) => Promise<T>): Promise<T> {
  if (!isBackgroundRemovalSupported()) {
    throw new BackgroundRemovalUnsupportedError('This browser lacks Web Workers or WebAssembly SIMD');
  }
  const requested = opts.backend ?? 'auto';
  if (requested !== 'auto') return task(requested);
  const first: Backend = autoBackend ?? (typeof navigator !== 'undefined' && 'gpu' in navigator ? 'webgpu' : 'wasm');
  if (first === 'wasm') return task('wasm');
  try {
    const result = await task('webgpu');
    autoBackend = 'webgpu';
    return result;
  } catch (err) {
    if (!(err instanceof BackgroundRemovalError) || (err.code !== 'unsupported' && err.code !== 'inference')) throw err;
    autoBackend = 'wasm';
    dropClient('webgpu', err);
    return task('wasm');
  }
}

function getClient(backend: Backend): Client {
  const existing = clients.get(backend);
  if (existing) return existing;
  const worker =
    backend === 'webgpu'
      ? new Worker(new URL('./worker-webgpu.ts', import.meta.url), { type: 'module', name: 'tinta-rmbg-webgpu' })
      : new Worker(new URL('./worker-wasm.ts', import.meta.url), { type: 'module', name: 'tinta-rmbg-wasm' });
  const client: Client = { worker, pending: new Map() };
  worker.onmessage = (e: MessageEvent<FromWorker>) => {
    const msg = e.data;
    const p = client.pending.get(msg.id);
    if (!p) return;
    if (msg.type === 'progress') {
      p.onProgress?.({ phase: msg.phase, ratio: msg.ratio });
      return;
    }
    client.pending.delete(msg.id);
    if (msg.type === 'error') p.reject(deserializeError(msg.error));
    else p.resolve(msg);
  };
  worker.onerror = (e) => {
    e.preventDefault();
    dropClient(backend, new ModelDownloadError(`Background removal worker failed to load: ${e.message || 'network error'}`));
  };
  clients.set(backend, client);
  return client;
}

function dropClient(backend: Backend, reason: Error): void {
  const client = clients.get(backend);
  if (!client) return;
  clients.delete(backend);
  client.worker.terminate();
  for (const p of client.pending.values()) p.reject(reason);
  client.pending.clear();
}

function request(backend: Backend, msg: ToWorker, transfer: Transferable[], opts: BackgroundRemovalOptions): Promise<FromWorker> {
  const { signal, onProgress } = opts;
  if (signal?.aborted) return Promise.reject(new BackgroundRemovalAbortError());
  const client = getClient(backend);
  const id = ++nextId;
  return new Promise<FromWorker>((resolve, reject) => {
    const onAbort = (): void => {
      if (!client.pending.delete(id)) return;
      client.worker.postMessage({ type: 'cancel', id } satisfies ToWorker);
      reject(new BackgroundRemovalAbortError());
    };
    const cleanup = (): void => signal?.removeEventListener('abort', onAbort);
    client.pending.set(id, {
      onProgress,
      resolve: (m) => {
        cleanup();
        resolve(m);
      },
      reject: (e) => {
        cleanup();
        reject(e);
      },
    });
    signal?.addEventListener('abort', onAbort, { once: true });
    client.worker.postMessage({ ...msg, id }, transfer);
  });
}
