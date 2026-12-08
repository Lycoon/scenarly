import { describe, expect, it } from "vitest";
import { getFontForCodePoint } from "@src/lib/adapters/pdf/pdf-utils";
import { getCjkFontCacheStatus, hasCjkCharacters, removeCjkFont } from "@src/lib/fonts/cjk-fonts";

describe("cjk-fonts", () => {
    it("detects Simplified Chinese, Traditional Chinese, Japanese, and Korean characters", () => {
        expect(hasCjkCharacters("Hello world 123")).toBe(false);
        expect(hasCjkCharacters("नमस्ते दुनिया")).toBe(false);
        expect(hasCjkCharacters("INT. 咖啡馆 - 夜")).toBe(true);
        expect(hasCjkCharacters("繁體中文劇本")).toBe(true);
        expect(hasCjkCharacters("これはテストです")).toBe(true);
        expect(hasCjkCharacters("안녕하세요")).toBe(true);
    });

    it("matches getFontForCodePoint SarasaMonoSC classification", () => {
        const samples = ["A", "é", "ह", "中", "繁", "あ", "ア", "한", "「"];
        for (const ch of samples) {
            const cp = ch.codePointAt(0)!;
            expect(hasCjkCharacters(ch)).toBe(getFontForCodePoint(cp) === "SarasaMonoSC");
        }
    });

    it("reports uninstalled state cleanly in browser IndexedDB", async () => {
        await removeCjkFont();
        const status = await getCjkFontCacheStatus();
        expect(status).toEqual({ installed: false, totalSize: 0 });
    });
});
