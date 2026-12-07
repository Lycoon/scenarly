export const CJK_FONT_FAMILY = "SarasaMonoSC";
export const CJK_FONT_CHANGED_EVENT = "scenarly:cjk-font-changed";

export interface CjkFontVariant {
    filename: string;
    weight: "400" | "700";
    style: "normal" | "italic";
    pdfStyle: "normal" | "bold" | "italic" | "bolditalic";
    byteSize: number;
}

export const CJK_FONT_VARIANTS: readonly CjkFontVariant[] = [
    { filename: "SarasaMonoSC-Regular.ttf", weight: "400", style: "normal", pdfStyle: "normal", byteSize: 25_543_636 },
    { filename: "SarasaMonoSC-Bold.ttf", weight: "700", style: "normal", pdfStyle: "bold", byteSize: 25_355_388 },
    { filename: "SarasaMonoSC-Italic.ttf", weight: "400", style: "italic", pdfStyle: "italic", byteSize: 26_411_360 },
    { filename: "SarasaMonoSC-BoldItalic.ttf", weight: "700", style: "italic", pdfStyle: "bolditalic", byteSize: 26_232_044 },
] as const;

/** Approximate HTTP gzip transfer size across all 4 SarasaMonoSC TTF files (~50.7 MiB). */
export const CJK_FONT_DOWNLOAD_SIZE_BYTES = 53_194_494;

/**
 * Matches characters routed to SarasaMonoSC in `pdf-utils.ts` (Hangul, Kana,
 * Bopomofo, CJK Unified Ideographs, compatibility forms, and fullwidth forms).
 */
const CJK_CHAR_RE =
    /[\u1100-\u11ff\u2e80-\u2fff\u3000-\u33ff\u3400-\u4dbf\u4e00-\u9fff\ua960-\ua97f\uac00-\ud7af\uf900-\ufaff\ufe30-\ufe4f\uff00-\uffef]|[\u{20000}-\u{323af}]/u;

/** True when `text` contains any CJK, Kana, Hangul, or fullwidth character. */
export function hasCjkCharacters(text: string): boolean {
    return text.length > 0 && CJK_CHAR_RE.test(text);
}

export function formatFontSize(bytes: number): string {
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Base URL where optional screenplay font packs live on the Cloudflare R2 CDN
 * (`assets.scenarly.com/fonts`), keeping the 99 MB CJK fonts out of the
 * repository, Vercel deployments, and Tauri app binaries. Overridable via
 * `NEXT_PUBLIC_FONTS_URL`.
 */
const DEFAULT_CJK_FONT_BASE_URL = "https://assets.scenarly.com/fonts";

export const CJK_FONT_BASE_URL = (process.env.NEXT_PUBLIC_FONTS_URL || DEFAULT_CJK_FONT_BASE_URL).replace(/\/+$/, "");

// ── IndexedDB persistence (`scenarly-fonts`) ──────────────────────────────────
// Dedicated database so both web and Tauri (including iOS custom URL schemes
// where CacheStorage may be unavailable) store font bytes reliably offline.

const FONT_DB_NAME = "scenarly-fonts";
const FONT_DB_VERSION = 1;
const FONT_STORE = "fonts";

interface StoredFontRow {
    filename: string;
    data: ArrayBuffer;
    size: number;
    installedAt: number;
}

let fontDbPromise: Promise<IDBDatabase> | null = null;

function openFontDb(): Promise<IDBDatabase> {
    if (typeof indexedDB === "undefined") {
        return Promise.reject(new Error("IndexedDB unavailable"));
    }
    if (fontDbPromise) return fontDbPromise;

    fontDbPromise = new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open(FONT_DB_NAME, FONT_DB_VERSION);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(FONT_STORE)) {
                db.createObjectStore(FONT_STORE, { keyPath: "filename" });
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => {
            fontDbPromise = null;
            reject(req.error);
        };
    });
    return fontDbPromise;
}

async function readAllStoredFonts(): Promise<StoredFontRow[]> {
    const db = await openFontDb();
    return new Promise((resolve, reject) => {
        const req = db.transaction(FONT_STORE, "readonly").objectStore(FONT_STORE).getAll();
        req.onsuccess = () => resolve((req.result as StoredFontRow[]) ?? []);
        req.onerror = () => reject(req.error);
    });
}

async function writeStoredFonts(rows: StoredFontRow[]): Promise<void> {
    const db = await openFontDb();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(FONT_STORE, "readwrite");
        const store = tx.objectStore(FONT_STORE);
        for (const row of rows) {
            store.put(row);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
}

async function clearStoredFonts(): Promise<void> {
    const db = await openFontDb();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(FONT_STORE, "readwrite");
        tx.objectStore(FONT_STORE).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
}

export async function getCjkFontCacheStatus(): Promise<{ installed: boolean; totalSize: number }> {
    if (typeof window === "undefined") return { installed: false, totalSize: 0 };
    try {
        const rows = await readAllStoredFonts();
        const byName = new Map(rows.map((r) => [r.filename, r]));
        const installed = CJK_FONT_VARIANTS.every((v) => byName.has(v.filename));
        const totalSize = installed
            ? CJK_FONT_VARIANTS.reduce((sum, v) => sum + (byName.get(v.filename)?.size ?? 0), 0)
            : 0;
        return { installed, totalSize };
    } catch {
        return { installed: false, totalSize: 0 };
    }
}

export async function loadCjkFontBuffers(): Promise<Record<string, ArrayBuffer> | null> {
    if (typeof window === "undefined") return null;
    try {
        const rows = await readAllStoredFonts();
        const byName = new Map(rows.map((r) => [r.filename, r]));
        const buffers: Record<string, ArrayBuffer> = {};
        for (const v of CJK_FONT_VARIANTS) {
            const row = byName.get(v.filename);
            if (!row?.data) return null;
            // Clone so transferring to a Web Worker never detaches IndexedDB references.
            buffers[v.filename] = row.data.slice(0);
        }
        return buffers;
    } catch {
        return null;
    }
}

// ── Runtime FontFace registration ─────────────────────────────────────────────

const registeredFaces: FontFace[] = [];
let registrationPromise: Promise<boolean> | null = null;

/** Load cached CJK FontFaces into `document.fonts` so the editor uses SarasaMonoSC. */
export async function registerCjkFontFaces(): Promise<boolean> {
    if (typeof document === "undefined" || typeof FontFace === "undefined") return false;
    if (registeredFaces.length === CJK_FONT_VARIANTS.length) return true;
    if (registrationPromise) return registrationPromise;

    registrationPromise = (async () => {
        try {
            const buffers = await loadCjkFontBuffers();
            if (!buffers) return false;
            const loaded: FontFace[] = [];
            for (const variant of CJK_FONT_VARIANTS) {
                const face = new FontFace(CJK_FONT_FAMILY, buffers[variant.filename], {
                    weight: variant.weight,
                    style: variant.style,
                });
                await face.load();
                document.fonts.add(face);
                loaded.push(face);
            }
            registeredFaces.splice(0, registeredFaces.length, ...loaded);
            return true;
        } catch {
            return false;
        } finally {
            registrationPromise = null;
        }
    })();

    return registrationPromise;
}

export function unregisterCjkFontFaces(): void {
    if (typeof document === "undefined") return;
    for (const face of registeredFaces) {
        document.fonts.delete(face);
    }
    registeredFaces.length = 0;
}

// ── Network download ──────────────────────────────────────────────────────────

async function fetchFontWithProgress(url: string, onBytes: (loaded: number) => void): Promise<ArrayBuffer> {
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(`Failed to fetch font (${response.status})`);
    }

    if (!response.body) {
        const buffer = await response.arrayBuffer();
        onBytes(buffer.byteLength);
        return buffer;
    }

    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        loaded += value.byteLength;
        onBytes(loaded);
    }

    const combined = new Uint8Array(loaded);
    let offset = 0;
    for (const chunk of chunks) {
        combined.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return combined.buffer;
}

/**
 * Download all 4 SarasaMonoSC variants, persist them in IndexedDB, and register
 * their CSS `FontFace`s in `document.fonts`.
 */
export async function downloadAndInstallCjkFont(
    onProgress?: (loaded: number, total: number) => void,
): Promise<number> {
    const perFileLoaded = new Map<string, number>();
    const rows: StoredFontRow[] = [];

    // Fetch streams report decompressed chunk bytes while Cloudflare CDN uses Brotli
    // (omitting Content-Length), so anchor the progress denominator to known file sizes.
    const report = () => {
        if (!onProgress) return;
        let loadedSum = 0;
        let knownTotalSum = 0;
        for (const v of CJK_FONT_VARIANTS) {
            const loaded = perFileLoaded.get(v.filename) ?? 0;
            loadedSum += loaded;
            knownTotalSum += Math.max(loaded, v.byteSize);
        }
        onProgress(loadedSum, Math.max(loadedSum, knownTotalSum));
    };

    for (const variant of CJK_FONT_VARIANTS) {
        const url = `${CJK_FONT_BASE_URL}/${variant.filename}`;
        const buffer = await fetchFontWithProgress(url, (loaded) => {
            perFileLoaded.set(variant.filename, loaded);
            report();
        });
        rows.push({
            filename: variant.filename,
            data: buffer,
            size: buffer.byteLength,
            installedAt: Date.now(),
        });
    }

    await writeStoredFonts(rows);
    await registerCjkFontFaces();
    return rows.reduce((sum, r) => sum + r.size, 0);
}

export async function removeCjkFont(): Promise<void> {
    unregisterCjkFontFaces();
    await clearStoredFonts();
}
