import { describe, expect, it } from "vitest";
import { HELP_BASE_URL, helpPageUrl, prepareArticleHtml, resolveHelpLocale } from "@src/lib/help/help-content";

const render = async (html: string) => {
    const div = document.createElement("div");
    div.innerHTML = await prepareArticleHtml(html);
    return div;
};

describe("prepareArticleHtml", () => {
    it("drops scripts, event handlers and inline styles", async () => {
        const div = await render(
            `<p style="color:red" onclick="alert(1)">Hi</p><script>alert(1)</script><img src="x.png" onerror="alert(1)">`,
        );
        expect(div.querySelector("script")).toBeNull();
        expect(div.querySelector("p")!.getAttribute("onclick")).toBeNull();
        expect(div.querySelector("p")!.getAttribute("style")).toBeNull();
        expect(div.querySelector("img")!.getAttribute("onerror")).toBeNull();
    });

    it("drops javascript: links", async () => {
        const div = await render(`<a href="javascript:alert(1)">x</a>`);
        expect(div.querySelector("a")!.getAttribute("href")).toBeNull();
    });

    it("resolves images against the knowledge base", async () => {
        const div = await render(`<img src="/help/images/export.png"><img src="images/import.png">`);
        const [rooted, relative] = [...div.querySelectorAll("img")].map((img) => img.getAttribute("src"));
        const origin = new URL(HELP_BASE_URL).origin;
        expect(rooted).toBe(`${origin}/help/images/export.png`);
        expect(relative).toBe(`${HELP_BASE_URL}/images/import.png`);
    });

    it("tags links to other articles so the tab opens them in place", async () => {
        const div = await render(
            `<a href="/help/import-a-screenplay">Import</a><a href="/help/fr/create-a-project">Créer</a><a href="/help/pt/welcome">Boas-vindas</a><a href="/help/de/welcome">Willkommen</a><a href="/help/nl/welcome">Welkom</a><a href="/help/pl/welcome">Witaj</a><a href="/help/it/welcome">Benvenuto</a><a href="/help/tr/welcome">Hoş geldiniz</a><a href="/help/ja/welcome">ようこそ</a><a href="/help/ko/welcome">환영합니다</a><a href="/help/zh/welcome">欢迎</a><a href="/help/zh-TW/welcome">歡迎</a><a href="/help/hi/welcome">स्वागत</a><a href="contact-support">Support</a>`,
        );
        const [
            rooted,
            localizedFr,
            localizedPt,
            localizedDe,
            localizedNl,
            localizedPl,
            localizedIt,
            localizedTr,
            localizedJa,
            localizedKo,
            localizedZh,
            localizedZhTw,
            localizedHi,
            relative,
        ] = [...div.querySelectorAll("a")];
        expect(rooted.getAttribute("data-help-slug")).toBe("import-a-screenplay");
        expect(localizedFr.getAttribute("data-help-slug")).toBe("create-a-project");
        expect(localizedPt.getAttribute("data-help-slug")).toBe("welcome");
        expect(localizedDe.getAttribute("data-help-slug")).toBe("welcome");
        expect(localizedNl.getAttribute("data-help-slug")).toBe("welcome");
        expect(localizedPl.getAttribute("data-help-slug")).toBe("welcome");
        expect(localizedIt.getAttribute("data-help-slug")).toBe("welcome");
        expect(localizedTr.getAttribute("data-help-slug")).toBe("welcome");
        expect(localizedJa.getAttribute("data-help-slug")).toBe("welcome");
        expect(localizedKo.getAttribute("data-help-slug")).toBe("welcome");
        expect(localizedZh.getAttribute("data-help-slug")).toBe("welcome");
        expect(localizedZhTw.getAttribute("data-help-slug")).toBe("welcome");
        expect(localizedHi.getAttribute("data-help-slug")).toBe("welcome");
        expect(relative.getAttribute("data-help-slug")).toBe("contact-support");
        expect(rooted.getAttribute("target")).toBeNull();
    });

    it("resolves help locales and localized URLs", () => {
        expect(resolveHelpLocale("fr")).toBe("fr");
        expect(resolveHelpLocale("es")).toBe("es");
        expect(resolveHelpLocale("pt")).toBe("pt");
        expect(resolveHelpLocale("de")).toBe("de");
        expect(resolveHelpLocale("nl")).toBe("nl");
        expect(resolveHelpLocale("pl")).toBe("pl");
        expect(resolveHelpLocale("it")).toBe("it");
        expect(resolveHelpLocale("tr")).toBe("tr");
        expect(resolveHelpLocale("ja")).toBe("ja");
        expect(resolveHelpLocale("ko")).toBe("ko");
        expect(resolveHelpLocale("zh")).toBe("zh");
        expect(resolveHelpLocale("zh-TW")).toBe("zh-TW");
        expect(resolveHelpLocale("hi")).toBe("hi");
        expect(resolveHelpLocale("ru")).toBe("en");
        expect(helpPageUrl(undefined, "en")).toBe(HELP_BASE_URL);
        expect(helpPageUrl(undefined, "fr")).toBe(`${HELP_BASE_URL}/fr`);
        expect(helpPageUrl(undefined, "pt")).toBe(`${HELP_BASE_URL}/pt`);
        expect(helpPageUrl(undefined, "de")).toBe(`${HELP_BASE_URL}/de`);
        expect(helpPageUrl(undefined, "nl")).toBe(`${HELP_BASE_URL}/nl`);
        expect(helpPageUrl(undefined, "pl")).toBe(`${HELP_BASE_URL}/pl`);
        expect(helpPageUrl(undefined, "it")).toBe(`${HELP_BASE_URL}/it`);
        expect(helpPageUrl(undefined, "tr")).toBe(`${HELP_BASE_URL}/tr`);
        expect(helpPageUrl(undefined, "ja")).toBe(`${HELP_BASE_URL}/ja`);
        expect(helpPageUrl(undefined, "ko")).toBe(`${HELP_BASE_URL}/ko`);
        expect(helpPageUrl(undefined, "zh")).toBe(`${HELP_BASE_URL}/zh`);
        expect(helpPageUrl(undefined, "zh-TW")).toBe(`${HELP_BASE_URL}/zh-TW`);
        expect(helpPageUrl(undefined, "hi")).toBe(`${HELP_BASE_URL}/hi`);
        expect(helpPageUrl("welcome", "es")).toBe(`${HELP_BASE_URL}/es/welcome`);
        expect(helpPageUrl("welcome", "pt")).toBe(`${HELP_BASE_URL}/pt/welcome`);
        expect(helpPageUrl("welcome", "de")).toBe(`${HELP_BASE_URL}/de/welcome`);
        expect(helpPageUrl("welcome", "nl")).toBe(`${HELP_BASE_URL}/nl/welcome`);
        expect(helpPageUrl("welcome", "pl")).toBe(`${HELP_BASE_URL}/pl/welcome`);
        expect(helpPageUrl("welcome", "it")).toBe(`${HELP_BASE_URL}/it/welcome`);
        expect(helpPageUrl("welcome", "tr")).toBe(`${HELP_BASE_URL}/tr/welcome`);
        expect(helpPageUrl("welcome", "ja")).toBe(`${HELP_BASE_URL}/ja/welcome`);
        expect(helpPageUrl("welcome", "ko")).toBe(`${HELP_BASE_URL}/ko/welcome`);
        expect(helpPageUrl("welcome", "zh")).toBe(`${HELP_BASE_URL}/zh/welcome`);
        expect(helpPageUrl("welcome", "zh-TW")).toBe(`${HELP_BASE_URL}/zh-TW/welcome`);
        expect(helpPageUrl("welcome", "hi")).toBe(`${HELP_BASE_URL}/hi/welcome`);
    });

    it("sends every other link to the browser", async () => {
        const div = await render(`<a href="/contact">Contact</a><a href="https://example.com/">Elsewhere</a>`);
        for (const a of div.querySelectorAll("a")) {
            expect(a.getAttribute("data-help-slug")).toBeNull();
            expect(a.getAttribute("target")).toBe("_blank");
        }
        expect(div.querySelector("a")!.getAttribute("href")).toBe(`${new URL(HELP_BASE_URL).origin}/contact`);
    });

    it("leaves in-page anchors alone", async () => {
        const div = await render(`<a href="#formats">Formats</a>`);
        const a = div.querySelector("a")!;
        expect(a.getAttribute("href")).toBe("#formats");
        expect(a.getAttribute("target")).toBeNull();
    });
});
