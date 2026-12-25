import { describe, expect, it } from "vitest";
import * as fflate from "fflate";

import {
    extensionForAssetMime,
    isAllowedAudioMime,
    isAllowedImageMime,
    normalizeAssetMime,
    verifyAssetBytesMatchMime,
} from "@src/lib/assets/asset-mime";
import { sha256Hex } from "@src/lib/assets/asset-hash";
import { importAudioFile, importImageFile, loadAssetObjectUrl } from "@src/lib/assets/asset-store";
import { getStorageProvider } from "@src/lib/persistence/storage-provider/storage-provider";
import { restoreScenarlyAssets } from "@src/lib/adapters/scenarly/scenarly-adapter";

const ascii = (s: string) => new TextEncoder().encode(s);
const pid = () => `mime-test-${Math.random().toString(36).slice(2)}`;

/** Minimal ISO BMFF `ftyp` box carrying the given 4-char brands. */
function makeFtypBox(...brands: string[]): Uint8Array {
    const major = brands[0];
    const compat = brands.slice(1);
    const size = 16 + compat.length * 4;
    const out = new Uint8Array(size);
    out[0] = (size >>> 24) & 0xff;
    out[1] = (size >>> 16) & 0xff;
    out[2] = (size >>> 8) & 0xff;
    out[3] = size & 0xff;
    out.set(ascii("ftyp"), 4);
    out.set(ascii(major), 8);
    compat.forEach((b, i) => out.set(ascii(b), 16 + i * 4));
    return out;
}

describe("asset MIME allowlist", () => {
    it("accepts safe raster image and audio types and normalizes aliases/parameters", () => {
        expect(normalizeAssetMime("image/png")).toBe("image/png");
        expect(normalizeAssetMime("IMAGE/JPG")).toBe("image/jpeg");
        expect(normalizeAssetMime("audio/mp4; codecs=mp4a.40.2")).toBe("audio/mp4");
        expect(normalizeAssetMime("audio/x-wav")).toBe("audio/wav");
        expect(normalizeAssetMime("audio/x-m4a")).toBe("audio/mp4");
        expect(normalizeAssetMime("audio/mp3")).toBe("audio/mpeg");

        expect(isAllowedImageMime("image/webp")).toBe(true);
        expect(isAllowedAudioMime("audio/ogg")).toBe(true);
        expect(extensionForAssetMime("image/jpeg")).toBe(".jpg");
        expect(extensionForAssetMime("audio/mp4")).toBe(".m4a");
    });

    it("rejects active and scriptable web content MIME types", () => {
        for (const dangerous of [
            "text/html",
            "text/html; charset=utf-8",
            "image/svg+xml",
            "application/xhtml+xml",
            "application/xml",
            "text/xml",
            "text/javascript",
            "application/javascript",
            "application/pdf",
            "application/octet-stream",
            "",
        ]) {
            expect(normalizeAssetMime(dangerous)).toBeNull();
            expect(isAllowedImageMime(dangerous)).toBe(false);
            expect(isAllowedAudioMime(dangerous)).toBe(false);
            expect(extensionForAssetMime(dangerous)).toBe("");
        }
    });
});

describe("verifyAssetBytesMatchMime", () => {
    it("accepts valid magic-byte headers for every allowed image and audio format", () => {
        expect(
            verifyAssetBytesMatchMime(
                new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]),
                "image/png",
            ),
        ).toBe(true);
        expect(verifyAssetBytesMatchMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), "image/jpeg")).toBe(true);
        expect(verifyAssetBytesMatchMime(ascii("GIF89a..."), "image/gif")).toBe(true);
        expect(verifyAssetBytesMatchMime(ascii("RIFF1234WEBP"), "image/webp")).toBe(true);
        expect(verifyAssetBytesMatchMime(makeFtypBox("avif", "mif1"), "image/avif")).toBe(true);
        expect(verifyAssetBytesMatchMime(new Uint8Array([0x42, 0x4d, ...new Array(12).fill(0)]), "image/bmp")).toBe(
            true,
        );
        expect(verifyAssetBytesMatchMime(makeFtypBox("M4A ", "isom"), "audio/mp4")).toBe(true);
        expect(verifyAssetBytesMatchMime(ascii("RIFF1234WAVE"), "audio/wav")).toBe(true);
        expect(verifyAssetBytesMatchMime(ascii("OggS\x00\x02"), "audio/ogg")).toBe(true);
        expect(verifyAssetBytesMatchMime(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x00]), "audio/webm")).toBe(true);
        expect(verifyAssetBytesMatchMime(ascii("fLaC\x00\x00"), "audio/flac")).toBe(true);
        expect(verifyAssetBytesMatchMime(ascii("ID3\x03\x00"), "audio/mpeg")).toBe(true);
        expect(verifyAssetBytesMatchMime(new Uint8Array([0xff, 0xfb, 0x90, 0x00]), "audio/mpeg")).toBe(true);
        expect(verifyAssetBytesMatchMime(new Uint8Array([0xff, 0xf1, 0x50, 0x80]), "audio/aac")).toBe(true);
    });

    it("rejects HTML/SVG bytes disguised under allowed image or audio MIME types", () => {
        const html = ascii("<!doctype html><html><body>hi</body></html>");
        const svg = ascii('<svg xmlns="http://www.w3.org/2000/svg"></svg>');

        for (const payload of [html, svg]) {
            expect(verifyAssetBytesMatchMime(payload, "image/png")).toBe(false);
            expect(verifyAssetBytesMatchMime(payload, "image/jpeg")).toBe(false);
            expect(verifyAssetBytesMatchMime(payload, "image/webp")).toBe(false);
            expect(verifyAssetBytesMatchMime(payload, "image/avif")).toBe(false);
            expect(verifyAssetBytesMatchMime(payload, "audio/mp4")).toBe(false);
            expect(verifyAssetBytesMatchMime(payload, "audio/mpeg")).toBe(false);
            expect(verifyAssetBytesMatchMime(payload, "audio/wav")).toBe(false);
        }

        // Cross-format mismatch: MP4 audio is not AVIF.
        expect(verifyAssetBytesMatchMime(makeFtypBox("M4A ", "isom"), "image/avif")).toBe(false);
        // Cross-format mismatch: PNG bytes are not JPEG.
        expect(
            verifyAssetBytesMatchMime(
                new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
                "image/jpeg",
            ),
        ).toBe(false);
    });
});

describe("client asset store and .scenarly restore enforcement", () => {
    it("refuses importing SVG or HTML files locally", async () => {
        const projectId = pid();
        const svgFile = new File([ascii('<svg xmlns="http://www.w3.org/2000/svg"></svg>')], "x.svg", {
            type: "image/svg+xml",
        });
        const htmlFile = new File([ascii("<html></html>")], "x.html", { type: "text/html" });

        await expect(importImageFile(projectId, svgFile)).rejects.toThrow(/Unsupported image type/);
        await expect(importImageFile(projectId, htmlFile)).rejects.toThrow(/Unsupported image type/);
        await expect(importAudioFile(projectId, htmlFile, "text/html")).rejects.toThrow(/Unsupported audio type/);
    });

    it("refuses creating a blob URL for a stored asset with a disallowed MIME type", async () => {
        const provider = await getStorageProvider();
        const projectId = pid();
        const bytes = ascii("<html></html>");
        const hash = await sha256Hex(bytes.buffer as ArrayBuffer);

        await provider.putAsset({
            key: `${projectId}/${hash}`,
            projectId,
            hash,
            mime: "text/html",
            size: bytes.byteLength,
            width: 0,
            height: 0,
            data: bytes.buffer as ArrayBuffer,
            createdAt: Date.now(),
        });

        expect(await loadAssetObjectUrl(projectId, hash)).toBeNull();
        await provider.deleteProjectAssets(projectId);
    });

    it("skips disallowed MIME types and hash-mismatched entries during .scenarly restore", async () => {
        const provider = await getStorageProvider();
        const projectId = pid();

        const validBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
        const validHash = await sha256Hex(validBytes.buffer as ArrayBuffer);
        const svgBytes = ascii('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
        const svgHash = await sha256Hex(svgBytes.buffer as ArrayBuffer);
        const fakeBytes = ascii("tampered");
        const wrongHash = "f".repeat(64);

        const archive = fflate.zipSync({
            "assets/manifest.json": fflate.strToU8(
                JSON.stringify({
                    version: 1,
                    assets: [
                        { file: `assets/${validHash}.png`, hash: validHash, mime: "image/png", width: 1, height: 1, size: validBytes.byteLength },
                        { file: `assets/${svgHash}.svg`, hash: svgHash, mime: "image/svg+xml", width: 1, height: 1, size: svgBytes.byteLength },
                        { file: `assets/${wrongHash}.png`, hash: wrongHash, mime: "image/png", width: 1, height: 1, size: fakeBytes.byteLength },
                    ],
                }),
            ),
            [`assets/${validHash}.png`]: validBytes,
            [`assets/${svgHash}.svg`]: svgBytes,
            [`assets/${wrongHash}.png`]: fakeBytes,
        });

        await restoreScenarlyAssets(projectId, archive.slice().buffer);

        expect(await provider.hasAsset(projectId, validHash)).toBe(true);
        expect(await provider.hasAsset(projectId, svgHash)).toBe(false);
        expect(await provider.hasAsset(projectId, wrongHash)).toBe(false);

        await provider.deleteProjectAssets(projectId);
    });
});
