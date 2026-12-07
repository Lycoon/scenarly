import type { ModelVariant } from "./runtime";

export const WASM_PATHS = "/tts/ort/";

export async function ensurePersistentStorage(): Promise<boolean> {
    return false;
}

export async function isModelInstalled(_variant: ModelVariant): Promise<boolean> {
    return false;
}

export function setActiveModel(_variant: ModelVariant): void {}

export async function installModel(
    _variant: ModelVariant,
    _onProgress?: (loaded: number, total: number) => void,
): Promise<void> {}

export async function prepareModel(_variant: ModelVariant): Promise<void> {
    throw new Error("Read Aloud is disabled");
}

export async function removeModel(_variant: ModelVariant): Promise<void> {}

export async function synthesize(_voiceId: string, _text: string): Promise<Blob> {
    throw new Error("Read Aloud is disabled");
}

export async function disposeWorker(): Promise<void> {}
