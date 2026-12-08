/**
 * Feature flag for Read Aloud (Kokoro-82M / ONNX Runtime).
 * Keep in its own zero-dependency module so Next config, asset scripts, and UI
 * all read the same switch: flipping this to `true` re-enables both the UI and
 * bundling of the ONNX WASM runtime.
 */
export const READ_ALOUD_ENABLED = false;
