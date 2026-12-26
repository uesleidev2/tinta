import type * as Ort from 'onnxruntime-web';
import {
  BackgroundRemovalAbortError,
  BackgroundRemovalError,
  BackgroundRemovalUnsupportedError,
  InferenceError,
  ModelDownloadError,
  serializeError,
} from './errors';
import { flattenOnWhite, lumaPlane, resample, toModelInput, toProbability, upscaleMask, workingSize } from './imageOps';
import { MODEL, type ModelSpec } from './models';
import type { Backend, FromWorker, LoadInfo, Phase, RunInfo, ToWorker } from './protocol';

type OrtModule = typeof Ort;

const MODEL_CACHE = 'tinta-ai-models-v1';
/** Long side of the grid the guided-filter refinement runs on. */
const REFINE_GRID = 1024;
const REFINE_EPS = 1e-3;

interface Loaded {
  session: Ort.InferenceSession;
  info: LoadInfo;
}

interface Loader {
  promise: Promise<Loaded>;
  controller: AbortController;
  waiters: Set<number>;
  done: boolean;
}

const scope = self as unknown as {
  postMessage(msg: FromWorker, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent<ToWorker>) => void) | null;
};

function post(msg: FromWorker, transfer: Transferable[] = []): void {
  scope.postMessage(msg, transfer);
}

/** Wires the worker message loop to one onnxruntime-web build. */
export function startEngine(ort: OrtModule, wasmUrl: string, backend: Backend): void {
  const cancelled = new Set<number>();
  let loader: Loader | null = null;
  let runtime: Promise<number> | null = null;
  let runChain: Promise<unknown> = Promise.resolve();

  ort.env.logLevel = 'error';
  ort.env.wasm.proxy = false;
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
  if (backend === 'webgpu') ort.env.webgpu.powerPreference = 'high-performance';

  scope.onmessage = (e) => {
    const msg = e.data;
    if (msg.type === 'cancel') {
      cancelled.add(msg.id);
      if (loader && loader.waiters.delete(msg.id) && !loader.done && loader.waiters.size === 0) {
        loader.controller.abort();
        loader = null;
      }
      return;
    }
    const id = msg.id;
    const work = msg.type === 'load' ? load(id).then((l) => post({ type: 'loaded', id, info: l.info })) : run(msg);
    work
      .catch((err: unknown) => {
        if (!cancelled.has(id)) post({ type: 'error', id, error: serializeError(err) });
      })
      .finally(() => cancelled.delete(id));
  };

  function progress(id: number, phase: Phase, ratio: number): void {
    if (!cancelled.has(id)) post({ type: 'progress', id, phase, ratio });
  }

  function load(id: number): Promise<Loaded> {
    if (!loader) {
      const controller = new AbortController();
      const waiters = new Set<number>();
      const created: Loader = {
        controller,
        waiters,
        done: false,
        promise: createSession(MODEL, controller.signal, (ratio) => {
          for (const w of waiters) progress(w, 'download', ratio);
        }),
      };
      created.promise.then(
        () => {
          created.done = true;
        },
        () => {
          if (loader === created) loader = null;
        },
      );
      loader = created;
    }
    const current = loader;
    current.waiters.add(id);
    return current.promise.finally(() => current.waiters.delete(id));
  }

  function ensureRuntime(signal: AbortSignal, onBytes: (loaded: number, total: number) => void): Promise<number> {
    runtime ??= (async () => {
      const bytes = await download(wasmUrl, 0, signal, onBytes);
      ort.env.wasm.wasmBinary = bytes;
      return bytes.byteLength;
    })().catch((err: unknown) => {
      runtime = null;
      throw err;
    });
    return runtime;
  }

  async function createSession(spec: ModelSpec, signal: AbortSignal, onProgress: (ratio: number) => void): Promise<Loaded> {
    const started = performance.now();
    if (backend === 'webgpu') await requireWebGpu();
    const totals = { runtime: [0, 0], model: [0, spec.bytes] };
    let last = 0;
    const report = (): void => {
      const loaded = totals.runtime[0]! + totals.model[0]!;
      const total = totals.runtime[1]! + totals.model[1]!;
      const ratio = total > 0 ? Math.min(1, loaded / total) : 0;
      if (ratio > last) onProgress((last = ratio));
    };
    onProgress(0);
    const [runtimeBytes, model] = await Promise.all([
      ensureRuntime(signal, (loaded, total) => {
        totals.runtime = [loaded, total];
        report();
      }),
      fetchModel(spec, signal, (loaded) => {
        totals.model[0] = loaded;
        report();
      }),
    ]);
    if (signal.aborted) throw new BackgroundRemovalAbortError();
    let session: Ort.InferenceSession;
    try {
      session = await ort.InferenceSession.create(model.bytes, {
        executionProviders: [backend],
        graphOptimizationLevel: 'all',
        logSeverityLevel: 3,
      });
    } catch (err) {
      throw new InferenceError(`Could not start the ${backend} runtime: ${describe(err)}`, { cause: err });
    }
    if (last < 1) onProgress(1);
    return {
      session,
      info: {
        backend,
        model: spec.id,
        modelBytes: model.bytes.byteLength,
        modelNetworkBytes: model.fromCache ? 0 : model.bytes.byteLength,
        modelFromCache: model.fromCache,
        runtimeBytes,
        loadMs: performance.now() - started,
      },
    };
  }

  async function run(msg: Extract<ToWorker, { type: 'run' }>): Promise<void> {
    const { id } = msg;
    const loaded = await load(id);
    if (cancelled.has(id)) return;
    const result = runChain.then(() => (cancelled.has(id) ? null : infer(loaded, msg)));
    runChain = result.catch(() => undefined);
    const done = await result;
    if (!done || cancelled.has(id)) return;
    progress(id, 'infer', 1);
    const mask = done.mask.buffer as ArrayBuffer;
    post({ type: 'result', id, mask, load: loaded.info, run: done.runInfo }, [mask]);
  }

  async function infer(
    loaded: Loaded,
    msg: Extract<ToWorker, { type: 'run' }>,
  ): Promise<{ mask: Uint8ClampedArray; runInfo: RunInfo } | null> {
    const { id, width, height } = msg;
    const spec = MODEL;
    progress(id, 'infer', 0);
    const t0 = performance.now();
    const image = flattenOnWhite(new Uint8ClampedArray(msg.pixels));
    const S = spec.inputSize;
    const input = toModelInput(resample(image, width, height, 4, S, S), S, spec.mean, spec.std);
    const t1 = performance.now();
    let raw: Float32Array;
    let dims: readonly number[];
    try {
      const { session } = loaded;
      const outputs = await session.run({ [session.inputNames[0]!]: new ort.Tensor('float32', input, [1, 3, S, S]) });
      const out = outputs[session.outputNames[0]!]!;
      if (out.type !== 'float32') throw new Error(`unexpected output type ${out.type}`);
      raw = out.data as Float32Array;
      dims = out.dims;
      for (const name of session.outputNames.slice(1)) outputs[name]?.dispose();
    } catch (err) {
      throw new InferenceError(`Inference failed: ${describe(err)}`, { cause: err });
    }
    const t2 = performance.now();
    if (cancelled.has(id)) return null;
    progress(id, 'infer', 0.9);
    const mh = dims[dims.length - 2] ?? S;
    const mw = dims[dims.length - 1] ?? S;
    const work = workingSize(width, height, REFINE_GRID);
    const maskWork = resample(toProbability(raw), mw, mh, 1, work.w, work.h);
    const guide = msg.refine ? lumaPlane(resample(image, width, height, 4, work.w, work.h)) : null;
    const radius = Math.max(2, Math.ceil((1.5 * Math.max(work.w, work.h)) / S));
    const mask = upscaleMask(maskWork, work.w, work.h, guide, image, width, height, { radius, eps: REFINE_EPS });
    const t3 = performance.now();
    return {
      mask,
      runInfo: { backend, model: spec.id, preprocessMs: t1 - t0, inferMs: t2 - t1, postprocessMs: t3 - t2 },
    };
  }
}

async function requireWebGpu(): Promise<void> {
  const gpu = (navigator as Partial<Navigator>).gpu;
  if (!gpu) throw new BackgroundRemovalUnsupportedError('WebGPU is not available in this browser');
  let adapter: GPUAdapter | null = null;
  try {
    adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' });
  } catch {
    adapter = null;
  }
  if (!adapter) throw new BackgroundRemovalUnsupportedError('No WebGPU adapter is available');
}

interface FetchedModel {
  bytes: Uint8Array<ArrayBuffer>;
  fromCache: boolean;
}

async function openCache(): Promise<Cache | null> {
  if (typeof caches === 'undefined') return null;
  try {
    return await caches.open(MODEL_CACHE);
  } catch {
    return null;
  }
}

async function fetchModel(spec: ModelSpec, signal: AbortSignal, onBytes: (loaded: number) => void): Promise<FetchedModel> {
  const cache = await openCache();
  const hit = await cache?.match(spec.url).catch(() => undefined);
  if (hit) {
    const bytes = new Uint8Array(await hit.arrayBuffer());
    if (bytes.byteLength === spec.bytes) {
      onBytes(spec.bytes);
      return { bytes, fromCache: true };
    }
    await cache?.delete(spec.url).catch(() => false);
  }
  const bytes = await download(spec.url, spec.bytes, signal, onBytes);
  if (bytes.byteLength !== spec.bytes) {
    throw new ModelDownloadError(`Model download was truncated (${bytes.byteLength} of ${spec.bytes} bytes)`);
  }
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const hex = Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
  if (hex !== spec.sha256) throw new ModelDownloadError('Model download failed its integrity check');
  if (cache) {
    const response = new Response(bytes, { headers: { 'Content-Type': 'application/octet-stream' } });
    await cache.put(spec.url, response).catch(() => undefined);
  }
  return { bytes, fromCache: false };
}

/** Streams a URL into memory, reporting (loaded, total) bytes; `expected` is used when Content-Length is absent. */
async function download(
  url: string,
  expected: number,
  signal: AbortSignal,
  onBytes: (loaded: number, total: number) => void,
): Promise<Uint8Array<ArrayBuffer>> {
  let response: Response;
  try {
    response = await fetch(url, { signal, credentials: 'omit' });
  } catch (err) {
    if (signal.aborted) throw new BackgroundRemovalAbortError();
    throw new ModelDownloadError(`Could not download ${url}: ${describe(err)}`, { cause: err });
  }
  if (!response.ok) throw new ModelDownloadError(`Could not download ${url}: HTTP ${response.status}`);
  const total = Number(response.headers.get('Content-Length')) || expected;
  onBytes(0, total);
  if (!response.body) {
    const whole = new Uint8Array(await response.arrayBuffer());
    onBytes(whole.byteLength, total);
    return whole;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      loaded += value.byteLength;
      onBytes(loaded, Math.max(total, loaded));
    }
  } catch (err) {
    if (signal.aborted) throw new BackgroundRemovalAbortError();
    throw new ModelDownloadError(`Download of ${url} was interrupted: ${describe(err)}`, { cause: err });
  }
  const out = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function describe(err: unknown): string {
  if (err instanceof BackgroundRemovalError) return err.message;
  return err instanceof Error ? err.message : String(err);
}
