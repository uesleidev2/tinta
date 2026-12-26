export type BackgroundRemovalErrorCode = 'unsupported' | 'network' | 'aborted' | 'inference' | 'invalid-input';

/** Base class for every failure surfaced by {@link removeBackground}; switch on `code` or use instanceof. */
export class BackgroundRemovalError extends Error {
  readonly code: BackgroundRemovalErrorCode;

  constructor(code: BackgroundRemovalErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'BackgroundRemovalError';
    this.code = code;
  }
}

/** The browser lacks Web Workers, WebAssembly SIMD, or (when forced) WebGPU. */
export class BackgroundRemovalUnsupportedError extends BackgroundRemovalError {
  constructor(message: string, options?: { cause?: unknown }) {
    super('unsupported', message, options);
    this.name = 'BackgroundRemovalUnsupportedError';
  }
}

/** The model or runtime could not be downloaded (offline, HTTP error, corrupt download). */
export class ModelDownloadError extends BackgroundRemovalError {
  constructor(message: string, options?: { cause?: unknown }) {
    super('network', message, options);
    this.name = 'ModelDownloadError';
  }
}

/** The caller's AbortSignal fired. */
export class BackgroundRemovalAbortError extends BackgroundRemovalError {
  constructor(message = 'Background removal was aborted', options?: { cause?: unknown }) {
    super('aborted', message, options);
    this.name = 'AbortError';
  }
}

/** The runtime failed to create the session or run the model. */
export class InferenceError extends BackgroundRemovalError {
  constructor(message: string, options?: { cause?: unknown }) {
    super('inference', message, options);
    this.name = 'InferenceError';
  }
}

export interface SerializedError {
  code: BackgroundRemovalErrorCode;
  message: string;
}

export function serializeError(err: unknown): SerializedError {
  if (err instanceof BackgroundRemovalError) return { code: err.code, message: err.message };
  if (err instanceof DOMException && err.name === 'AbortError') return { code: 'aborted', message: err.message };
  return { code: 'inference', message: err instanceof Error ? err.message : String(err) };
}

export function deserializeError(e: SerializedError): BackgroundRemovalError {
  switch (e.code) {
    case 'unsupported':
      return new BackgroundRemovalUnsupportedError(e.message);
    case 'network':
      return new ModelDownloadError(e.message);
    case 'aborted':
      return new BackgroundRemovalAbortError(e.message);
    case 'inference':
      return new InferenceError(e.message);
    case 'invalid-input':
      return new BackgroundRemovalError('invalid-input', e.message);
  }
}
