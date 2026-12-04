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
            `<a href="/help/import-a-screenplay">Import</a><a href="/help/fr/create-a-project">Créer</a><a href="contact-support">Support</a>`,
        );
        const [rooted, localized, relative] = [...div.querySelectorAll("a")];
        expect(rooted.getAttribute("data-help-slug")).toBe("import-a-screenplay");
        expect(localized.getAttribute("data-help-slug")).toBe("create-a-project");
        expect(relative.getAttribute("data-help-slug")).toBe("contact-support");
        expect(rooted.getAttribute("target")).toBeNull();
    });

    it("resolves help locales and localized URLs", () => {
        expect(resolveHelpLocale("fr")).toBe("fr");
        expect(resolveHelpLocale("es")).toBe("es");
        expect(resolveHelpLocale("de")).toBe("en");
        expect(helpPageUrl(undefined, "en")).toBe(HELP_BASE_URL);
        expect(helpPageUrl(undefined, "fr")).toBe(`${HELP_BASE_URL}/fr`);
        expect(helpPageUrl("welcome", "es")).toBe(`${HELP_BASE_URL}/es/welcome`);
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
