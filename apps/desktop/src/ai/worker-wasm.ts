import * as ort from 'onnxruntime-web/wasm';
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import { startEngine } from './engine';

startEngine(ort, wasmUrl, 'wasm');
