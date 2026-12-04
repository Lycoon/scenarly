import { describe, expect, it } from "vitest";
import { HelpSearchEntry, highlightRuns, searchHelp, searchIndexFromList } from "@src/lib/help/help-search";

const entry = (over: Partial<HelpSearchEntry> & Pick<HelpSearchEntry, "slug" | "title">): HelpSearchEntry => ({
    summary: "",
    category: "Writing",
    headings: [],
    text: "",
    ...over,
});

const index: HelpSearchEntry[] = [
    entry({
        slug: "dictation",
        title: "Dictate your script",
        summary: "Speak and the words appear.",
        text: "Hold the microphone button to dictate.",
    }),
    entry({
        slug: "export-your-screenplay",
        title: "Export your screenplay",
        category: "Files",
        summary: "PDF, Final Draft and Fountain.",
        headings: [{ id: "formats", text: "Formats" }],
        text: "Choose a format. Formats include PDF and Fountain. The résumé page is optional.",
    }),
    entry({
        slug: "revisions",
        title: "Revisions",
        summary: "Track changes between drafts.",
        text: "Each revision gets a colour. Export them as PDF.",
    }),
];

const slugs = (query: string) => searchHelp(index, query).results.map((r) => r.entry.slug);

describe("searchHelp", () => {
    it("ranks a title match above a body match", () => {
        expect(slugs("export")).toEqual(["export-your-screenplay", "revisions"]);
    });

    it("finds an article by its slug", () => {
        expect(slugs("dictation")[0]).toBe("dictation");
    });

    it("needs every word to appear", () => {
        expect(slugs("export microphone")).toEqual([]);
    });

    it("ignores accents and case", () => {
        expect(slugs("RESUME")).toEqual(["export-your-screenplay"]);
    });

    it("points at the matching section when the title doesn't match", () => {
        const [result] = searchHelp(index, "formats").results;
        expect(result.anchor).toBe("formats");
        expect(result.section).toBe("Formats");
    });

    it("corrects a typo when nothing matches as typed", () => {
        const { results, correctedTo } = searchHelp(index, "screnplay");
        expect(correctedTo).toBe("screenplay");
        expect(results[0].entry.slug).toBe("export-your-screenplay");
    });

    it("corrects typos across non-ASCII Unicode letters", () => {
        const unicodeIndex: HelpSearchEntry[] = [
            entry({
                slug: "turkish-guide",
                title: "Yazım kılavuz",
                text: "Senaryo yazım kuralları ve başlıklar.",
            }),
        ];
        const { results, correctedTo } = searchHelp(unicodeIndex, "kılavz");
        expect(correctedTo).toBe("kılavuz");
        expect(results[0].entry.slug).toBe("turkish-guide");
    });

    it("returns nothing for an empty query", () => {
        expect(searchHelp(index, "   ").results).toEqual([]);
    });

    it("searches titles and summaries from the article list alone", () => {
        const list = searchIndexFromList({
            version: 1,
            articles: [
                {
                    slug: "revisions",
                    title: "Revisions",
                    summary: "Track changes.",
                    category: "Writing",
                },
            ],
        });
        expect(searchHelp(list, "track").results.map((r) => r.entry.slug)).toEqual(["revisions"]);
    });
});

describe("highlightRuns", () => {
    it("marks every match, accents included", () => {
        expect(highlightRuns("Résumé and resume", "resume")).toEqual([
            { text: "Résumé", marked: true },
            { text: " and ", marked: false },
            { text: "resume", marked: true },
        ]);
    });
});
