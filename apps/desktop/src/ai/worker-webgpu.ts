import * as ort from 'onnxruntime-web/webgpu';
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import { startEngine } from './engine';

startEngine(ort, wasmUrl, 'webgpu');
