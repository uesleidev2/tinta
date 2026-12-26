import type { SerializedError } from './errors';

export type Backend = 'webgpu' | 'wasm';
export type Phase = 'download' | 'infer';

export interface LoadInfo {
  backend: Backend;
  model: string;
  /** Model bytes fetched over the network for this load (0 when served from the Cache API). */
  modelNetworkBytes: number;
  modelBytes: number;
  modelFromCache: boolean;
  /** Size of the onnxruntime-web WebAssembly binary (served from the HTTP cache after the first visit). */
  runtimeBytes: number;
  loadMs: number;
}

export interface RunInfo {
  backend: Backend;
  model: string;
  preprocessMs: number;
  inferMs: number;
  postprocessMs: number;
}

export type ToWorker =
  | { type: 'load'; id: number }
  | { type: 'run'; id: number; width: number; height: number; pixels: ArrayBuffer; refine: boolean }
  | { type: 'cancel'; id: number };

export type FromWorker =
  | { type: 'progress'; id: number; phase: Phase; ratio: number }
  | { type: 'loaded'; id: number; info: LoadInfo }
  | { type: 'result'; id: number; mask: ArrayBuffer; load: LoadInfo; run: RunInfo }
  | { type: 'error'; id: number; error: SerializedError };
