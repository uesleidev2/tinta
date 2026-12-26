export interface ModelSpec {
  id: string;
  /** Immutable URL pinned to a repository revision. */
  url: string;
  bytes: number;
  sha256: string;
  /** Square input resolution expected by the network. */
  inputSize: number;
  mean: readonly [number, number, number];
  std: readonly [number, number, number];
  license: string;
}

/**
 * U-2-Netp (Apache-2.0, xuebinqin/U-2-Net; ONNX export from rembg, MIT): a 4.6 MB salient-object model whose
 * first output is already a sigmoid probability map. See docs/BACKGROUND_REMOVAL.md for why it was chosen.
 */
export const MODEL: ModelSpec = {
  id: 'u2netp',
  url: 'https://huggingface.co/BritishWerewolf/U-2-Netp/resolve/7112208dbac3a3642496c8d54e2f0f9bb3dc1dc8/onnx/model.onnx',
  bytes: 4_574_861,
  sha256: '309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8',
  inputSize: 320,
  mean: [0.485, 0.456, 0.406],
  std: [0.229, 0.224, 0.225],
  license: 'Apache-2.0',
};
