# Background removal

Tinta's "Remove background" runs a salient-object segmentation model on the user's own computer: nothing is uploaded.
The engine lives in `apps/desktop/src/ai/`. It is loaded with a dynamic `import()`, so it never adds to the main bundle.
The model and the ONNX runtime run in a Web Worker, so the UI thread stays free.

## Public API (`apps/desktop/src/ai/backgroundRemoval.ts`)

```ts
removeBackground(image: ImageData, opts?: {
  signal?: AbortSignal;
  onProgress?: (p: { phase: 'download' | 'infer'; ratio: number }) => void;
  backend?: 'auto' | 'webgpu' | 'wasm';   // default 'auto'
  refine?: boolean;                        // guided-filter edge refinement, default true
}): Promise<Uint8ClampedArray>             // foreground alpha 0..255, length width*height

removeBackgroundDetailed(image, opts?): Promise<{ mask; load: LoadInfo; run: RunInfo }>  // + backend, sizes, timings
isBackgroundRemovalSupported(): boolean    // Web Workers + WebAssembly SIMD (WebGPU is optional)
preloadBackgroundRemoval(opts?): Promise<LoadInfo>  // warm the worker, runtime and model ahead of time
disposeBackgroundRemoval(): void           // terminate the workers (frees model/GPU memory)
```

Errors are all `BackgroundRemovalError` subclasses. Switch on `code`:

| class | `code` | when |
| --- | --- | --- |
| `BackgroundRemovalUnsupportedError` | `unsupported` | No Worker/WASM SIMD, or `backend: 'webgpu'` without a WebGPU adapter |
| `ModelDownloadError` | `network` | Model/runtime fetch failed, HTTP error, truncated or hash-mismatched download, or the worker chunk failed to load (offline) |
| `BackgroundRemovalAbortError` (`name === 'AbortError'`) | `aborted` | The caller's `signal` fired |
| `InferenceError` | `inference` | The runtime could not create the session or run the model |
| `BackgroundRemovalError` | `invalid-input` | Empty or malformed `ImageData` |

With `backend: 'auto'`, the engine tries WebGPU first. If WebGPU is unavailable (`unsupported`) or fails (`inference`), it falls back to WASM and remembers that choice for the session.

Aborting rejects the call immediately. A download in progress is cancelled once no other caller is waiting on it. A
run that has already started finishes in the worker and its result is discarded. Concurrent calls share one model
download and run one at a time.

## Pipeline

1. **Preprocess (worker).** Composite any transparency over white. Resize to 320×320 with an antialiased bilinear
   (triangle) filter, the same filter as Pillow's `BILINEAR`. Then apply ImageNet mean/std normalization and lay the
   data out as NCHW float32.
2. **Infer.** onnxruntime-web runs on the WebGPU EP or the WASM CPU EP. The first output (`d0`, already a sigmoid
   map) is min-max normalized, as rembg does.
3. **Upscale + refine.** This is a fast guided filter (He & Sun 2015). The mask is resized to a working grid whose
   long side is at most 1024 px. Guided-filter coefficients are solved there against the image's luminance, with
   radius ≈ 1.5 × the upscale factor and ε = 1e-3. The coefficients are then bilinearly upsampled and applied to the
   full-resolution luminance. Edges snap to the image, fine strands such as whiskers survive, and flat regions keep
   the model's value. `refine: false` gives a plain bilinear upscale instead.

All pre- and post-processing is plain JS float math (`imageOps.ts`), so it's deterministic. The check below
verifies that three runs on one machine (cold, warm, and a fresh worker) produce byte-identical masks on both
backends. Cross-machine equality isn't guaranteed (GPU/driver float differences). That's fine because the mask is
computed by one peer and shared as pixels.

## Model and licenses

| component | license | source |
| --- | --- | --- |
| **U-2-Netp** weights (`u2netp`, 4,574,861 bytes, SHA-256 `309c8469…f4ddd8`) | Apache-2.0 | Model: [xuebinqin/U-2-Net](https://github.com/xuebinqin/U-2-Net) ([LICENSE](https://github.com/xuebinqin/U-2-Net/blob/master/LICENSE)). ONNX export: [rembg](https://github.com/danielgatis/rembg) (MIT). Fetched from [BritishWerewolf/U-2-Netp](https://huggingface.co/BritishWerewolf/U-2-Netp) (model card: `license: apache-2.0`), pinned to revision `7112208dbac3a3642496c8d54e2f0f9bb3dc1dc8` |
| **onnxruntime-web** 1.31.1 | MIT | [microsoft/onnxruntime](https://github.com/microsoft/onnxruntime/blob/main/LICENSE) |

The worker verifies the size and SHA-256 of every network download before caching it.

### Alternatives evaluated

- **BiRefNet_lite** ([onnx-community/BiRefNet_lite-ONNX](https://huggingface.co/onnx-community/BiRefNet_lite-ONNX), MIT,
  upstream [ZhengPeng7/BiRefNet](https://github.com/ZhengPeng7/BiRefNet) MIT). It has the best quality, but:
  - Its smallest published file is fp16 at 114.5 MB (fp32 is 224 MB), which is over the ~50 MB budget.
  - It does not run on our test GPU (Intel Gen12 iGPU, Edge 159). Its decoder has 16- and 32-way `Split`/`Concat`
    nodes, and ORT's native WebGPU EP needs more storage buffers per shader stage (17+) than the adapter allows (16).
  - Other runtimes failed too. ORT 1.31's JSEP build fails on a WGSL `Slice` shader, and ORT 1.20/1.22 run out of
    memory.
  - It's impractical on the WASM CPU backend at 1024².

  Worth revisiting once ORT splits wide Split/Concat ops, or if a permissive int8 export appears.
- **ISNet / `onnx-community/ISNet-ONNX`**: rejected. The ONNX port is tagged **AGPL-3.0** (imgly).
- **briaai RMBG-1.4 / 2.0**: rejected. Non-commercial license.
- **@imgly/background-removal**: rejected. AGPL.
- **MODNet** (Apache-2.0): portrait-only matting, so it's poor on objects and drawings.
- **U-2-Net full** (176 MB) and **InSPyReNet** (MIT, 190–395 MB): too large.
- **@huggingface/transformers** (Apache-2.0): not used. v4 depends on `sharp` and `onnxruntime-node` (native
  postinstall downloads) and adds nothing we need over calling onnxruntime-web directly.

## Downloads and caching

| item | bytes | cached in |
| --- | --- | --- |
| Model (from huggingface.co, redirects to its CDN) | 4.6 MB | Cache API `tinta-ai-models-v1` (key: pinned URL) |
| Runtime, WASM backend (`ort-wasm-simd-threaded.wasm`) | 14.8 MB (3.9 MB gzip) | HTTP cache (`/assets/*` is served `immutable`) |
| Runtime, WebGPU backend (`ort-wasm-simd-threaded.asyncify.wasm`) | 28.7 MB (7.3 MB gzip) | HTTP cache |
| JS: `backgroundRemoval-*.js` / `worker-wasm-*.js` / `worker-webgpu-*.js` | 3.7 / 85 / 130 kB | HTTP cache |

A first run downloads 19.4 MB (WASM) or 33.3 MB (WebGPU) in total. The Node server doesn't compress, so these are
the bytes on the wire. The runtime is fetched by the worker itself and handed to ORT as `env.wasm.wasmBinary`.

The runtime `.wasm` URLs come from Vite `?url` imports in `worker-*.ts`, so they work unchanged in `npm run dev`
and in `npm run build` + `npm start`. **No `vite.config.ts` change is needed.** Vite's default `iife` worker format
is fine because each worker has static imports only. The Cache API needs a secure context (`https:` or `localhost`).
Elsewhere, for example over LAN `http://192.168.x.x`, the model is re-fetched each session. WebGPU also requires a
secure context.

**Deployment notes**

- If a Content-Security-Policy is ever added, it needs:
  - `connect-src https://huggingface.co https://*.hf.co` for the model and its CDN redirect
  - `worker-src 'self'`
  - `'wasm-unsafe-eval'` in `script-src`
- To self-host the model, copy `model.onnx` into `apps/desktop/public/models/` and point `MODEL.url` in
  `models.ts` at it. Keep the size and SHA-256.
- WASM runs single-threaded, because the app isn't cross-origin isolated (no COOP/COEP headers). If those headers
  are added, the engine uses up to 4 threads automatically.

## Measured (headless Edge 159, Intel Gen12 iGPU, Windows; `node .e2e-rmbg.mjs --prod`)

| | WebGPU | WASM (1 thread) |
| --- | --- | --- |
| Cold first call (download + init + run, 768×512) | 5.8 s (load 4.4 s) | 6.2 s (load 3.2 s) |
| Warm call, 768×512 | 1.07 s (infer 0.91 s) | 3.1 s (infer 2.9 s) |
| New worker, model from Cache API | 3.2 s (load 2.0 s) | 3.6 s (load 0.6 s) |
| 2877×3456 photo (pre / infer / post) | 2.9 s (0.6 / 0.9 / 1.4) | 4.6 s (0.4 / 3.0 / 1.2) |
| IoU, synthetic disc (threshold 128) | 0.9990 | 0.9990 |
| IoU, synthetic outlined star "drawing" | 0.9958 | 0.9958 |
| Byte-identical across 3 runs | yes | yes |

The machine had unrelated background CPU load, so treat these timings as indicative. Real photos (a public-domain
dog, a CC0 cat) give good silhouettes. Very soft or ambiguous subjects, such as a close-up face whose body fades into
the background, come out semi-transparent. That's the trade-off of a 4.6 MB model.

## Dev check

- **Page:** `apps/desktop/src/ai/check-remove-bg.html`. Dev-only, served by Vite at
  `/src/ai/check-remove-bg.html`, and not part of the app build.
- **Driver:** a local, git-excluded `.e2e-rmbg.mjs` at the repo root.
- **What it runs:** in headless Edge (playwright-core), a synthetic disc and drawing (IoU vs. ground truth) and two
  Wikimedia photos (public domain / CC0).
- **What it reports:** download sizes, cold/warm/restart timings, the backend used and determinism.
- **Output:** PNGs saved to `~/.capy/work/rmbg/`.

`--prod` vite-builds the page with the real `vite.config.ts` and serves it from `apps/server` on :5181.
`--errors` additionally checks abort before, during download and during inference, invalid input, a blocked model
host and offline mode.
