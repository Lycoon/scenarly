/**
 * Media-type policy and content sniffing for board assets (images & audio).
 *
 * Only non-scriptable raster image and audio formats are accepted. Active web
 * formats (`image/svg+xml`, `text/html`, `application/xhtml+xml`, XML, scripts)
 * are explicitly rejected both on client import/restore and on server upload,
 * preventing stored same-origin XSS when assets are fetched or opened directly.
 */

export const ALLOWED_IMAGE_MIMES = [
    "image/png",
    "image/jpeg",
    "image/gif",
    "image/webp",
    "image/avif",
    "image/bmp",
] as const;

export const ALLOWED_AUDIO_MIMES = [
    "audio/mp4",
    "audio/aac",
    "audio/mpeg",
    "audio/wav",
    "audio/ogg",
    "audio/webm",
    "audio/flac",
] as const;

export const ALLOWED_ASSET_MIMES = [...ALLOWED_IMAGE_MIMES, ...ALLOWED_AUDIO_MIMES] as const;

export type AllowedImageMime = (typeof ALLOWED_IMAGE_MIMES)[number];
export type AllowedAudioMime = (typeof ALLOWED_AUDIO_MIMES)[number];
export type AllowedAssetMime = (typeof ALLOWED_ASSET_MIMES)[number];

export const ASSET_HASH_PATTERN = /^[0-9a-f]{64}$/i;

const IMAGE_MIME_SET = new Set<string>(ALLOWED_IMAGE_MIMES);
const AUDIO_MIME_SET = new Set<string>(ALLOWED_AUDIO_MIMES);
const ASSET_MIME_SET = new Set<string>(ALLOWED_ASSET_MIMES);

const MIME_ALIASES: Record<string, AllowedAssetMime> = {
    "image/jpg": "image/jpeg",
    "audio/x-wav": "audio/wav",
    "audio/wave": "audio/wav",
    "audio/x-m4a": "audio/mp4",
    "audio/m4a": "audio/mp4",
    "audio/mp3": "audio/mpeg",
    "audio/x-flac": "audio/flac",
};

/**
 * Strip parameters (such as `;codecs=...`), normalize casing and common benign
 * aliases, and return the canonical allowlisted MIME type — or `null` if the
 * type is disallowed.
 */
export function normalizeAssetMime(raw: string | null | undefined): AllowedAssetMime | null {
    if (!raw) return null;
    const base = raw.split(";")[0].trim().toLowerCase();
    const canonical = MIME_ALIASES[base] ?? base;
    return ASSET_MIME_SET.has(canonical) ? (canonical as AllowedAssetMime) : null;
}

export function isAllowedImageMime(raw: string | null | undefined): boolean {
    const normalized = normalizeAssetMime(raw);
    return normalized !== null && IMAGE_MIME_SET.has(normalized);
}

export function isAllowedAudioMime(raw: string | null | undefined): boolean {
    const normalized = normalizeAssetMime(raw);
    return normalized !== null && AUDIO_MIME_SET.has(normalized);
}

export function isAllowedAssetMime(raw: string | null | undefined): boolean {
    return normalizeAssetMime(raw) !== null;
}

/** Safe file extension (with leading dot) for an allowlisted asset MIME type. */
export function extensionForAssetMime(mime: string): string {
    switch (normalizeAssetMime(mime)) {
        case "image/png":
            return ".png";
        case "image/jpeg":
            return ".jpg";
        case "image/gif":
            return ".gif";
        case "image/webp":
            return ".webp";
        case "image/avif":
            return ".avif";
        case "image/bmp":
            return ".bmp";
        case "audio/mp4":
            return ".m4a";
        case "audio/aac":
            return ".aac";
        case "audio/mpeg":
            return ".mp3";
        case "audio/wav":
            return ".wav";
        case "audio/ogg":
            return ".ogg";
        case "audio/webm":
            return ".webm";
        case "audio/flac":
            return ".flac";
        default:
            return "";
    }
}

// ── Magic-byte verification (server upload gate) ───────────────────────────────

function matchesAscii(bytes: Uint8Array, offset: number, text: string): boolean {
    if (offset < 0 || bytes.length < offset + text.length) return false;
    for (let i = 0; i < text.length; i++) {
        if (bytes[offset + i] !== text.charCodeAt(i)) return false;
    }
    return true;
}

function readFourCC(bytes: Uint8Array, offset: number): string {
    return String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
}

function parseIsoBmffBrands(bytes: Uint8Array): string[] | null {
    if (bytes.length < 12 || !matchesAscii(bytes, 4, "ftyp")) return null;
    const boxSize =
        ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0;
    if (boxSize < 12) return null;

    const end = Math.min(bytes.length, boxSize, 4096);
    const brands: string[] = [readFourCC(bytes, 8)];
    for (let offset = 16; offset + 4 <= end; offset += 4) {
        brands.push(readFourCC(bytes, offset));
    }
    return brands;
}

/**
 * Verify that `bytes` begins with a valid file signature matching `mime`.
 * Prevents uploading HTML/SVG/script content disguised under an image or audio
 * MIME type.
 */
export function verifyAssetBytesMatchMime(bytes: Uint8Array, mime: AllowedAssetMime): boolean {
    if (bytes.length === 0) return false;

    switch (mime) {
        case "image/png":
            return (
                bytes.length >= 8 &&
                bytes[0] === 0x89 &&
                bytes[1] === 0x50 &&
                bytes[2] === 0x4e &&
                bytes[3] === 0x47 &&
                bytes[4] === 0x0d &&
                bytes[5] === 0x0a &&
                bytes[6] === 0x1a &&
                bytes[7] === 0x0a
            );

        case "image/jpeg":
            return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;

        case "image/gif":
            return matchesAscii(bytes, 0, "GIF87a") || matchesAscii(bytes, 0, "GIF89a");

        case "image/webp":
            return matchesAscii(bytes, 0, "RIFF") && matchesAscii(bytes, 8, "WEBP");

        case "image/avif": {
            const brands = parseIsoBmffBrands(bytes);
            return brands !== null && brands.some((b) => b === "avif" || b === "avis");
        }

        case "image/bmp":
            return bytes.length >= 14 && bytes[0] === 0x42 && bytes[1] === 0x4d;

        case "audio/mp4": {
            const brands = parseIsoBmffBrands(bytes);
            return brands !== null;
        }

        case "audio/wav":
            return matchesAscii(bytes, 0, "RIFF") && matchesAscii(bytes, 8, "WAVE");

        case "audio/ogg":
            return matchesAscii(bytes, 0, "OggS");

        case "audio/webm":
            return (
                bytes.length >= 4 &&
                bytes[0] === 0x1a &&
                bytes[1] === 0x45 &&
                bytes[2] === 0xdf &&
                bytes[3] === 0xa3
            );

        case "audio/flac":
            return matchesAscii(bytes, 0, "fLaC");

        case "audio/mpeg":
            return (
                matchesAscii(bytes, 0, "ID3") ||
                (bytes.length >= 2 &&
                    bytes[0] === 0xff &&
                    (bytes[1] & 0xe0) === 0xe0 &&
                    (bytes[1] & 0x06) !== 0x00)
            );

        case "audio/aac":
            return (
                matchesAscii(bytes, 0, "ADIF") ||
                matchesAscii(bytes, 0, "ID3") ||
                (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xf6) === 0xf0)
            );
    }
}
