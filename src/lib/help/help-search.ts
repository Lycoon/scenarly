import z from "zod";

import {
    HelpIndex,
    HelpLocale,
    fetchHelpJson,
    helpLocaleBaseUrl,
    readHelpCache,
    writeHelpCache,
} from "./help-content";

/**
 * Search over the knowledge base for the dashboard's Help tab, the same search
 * as the box on scenarly.com/help. The ranking, typo correction and
 * highlighting below mirror `landing/components/home/help/HelpSearch.tsx`
 * (the two builds can't share code), so a query finds the same articles in
 * the app as on the web. Change both together.
 *
 * The index is `/help/search-index.json`, written by `landing/lib/help.ts`
 * (`getHelpSearchIndex`): every article's title, summary, category, section
 * headings and plain text.
 */

const SearchEntrySchema = z.object({
    slug: z.string().regex(/^[a-z0-9-]+$/),
    title: z.string(),
    summary: z.string(),
    category: z.string(),
    headings: z.array(z.object({ id: z.string(), text: z.string() })),
    text: z.string(),
});

const SearchIndexSchema = z.array(SearchEntrySchema);

export type HelpSearchEntry = z.infer<typeof SearchEntrySchema>;

export const fetchHelpSearchIndex = async (locale: HelpLocale = "en"): Promise<HelpSearchEntry[]> =>
    SearchIndexSchema.parse(await fetchHelpJson(`${helpLocaleBaseUrl(locale)}/search-index.json`));

const searchIndexKey = (locale: HelpLocale = "en") => (locale === "en" ? "search-index" : `search-index:${locale}`);
export const readCachedSearchIndex = (locale: HelpLocale = "en") =>
    readHelpCache(searchIndexKey(locale), SearchIndexSchema);
export const cacheSearchIndex = (index: HelpSearchEntry[], locale: HelpLocale = "en") =>
    writeHelpCache(searchIndexKey(locale), index);

/**
 * A search index made from the article list alone (titles, summaries,
 * categories), for when the full index can't be had: offline before it was
 * ever saved, or a site that doesn't serve it yet. Finds fewer articles, but
 * finds the obvious ones.
 */
export const searchIndexFromList = (index: HelpIndex): HelpSearchEntry[] =>
    index.articles.map((article) => ({
        ...article,
        headings: [],
        text: article.summary,
    }));

/**
 * Lower-case and without accents, so "resume" finds "résumé". NFD (not NFKD)
 * so compatibility characters such as "…" aren't expanded: the result keeps one
 * character per character of the input, which `highlight` relies on.
 */
const normalize = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

const tokenize = (query: string) => normalize(query).split(/\s+/).filter(Boolean);

export type HelpSearchResult = {
    entry: HelpSearchEntry;
    /** The id of the section the best match is in, when it's a heading rather than the article itself. */
    anchor?: string;
    section?: string;
    snippet: string;
    score: number;
};

const MAX_RESULTS = 8;
// A little context before the first match and more after it, so the match is
// near the start of the snippet and survives the two-line cap.
const SNIPPET_BEFORE = 30;
const SNIPPET_AFTER = 160;

/** A short extract of `text` starting just before the first match, cut at word boundaries. */
const snippetAround = (text: string, tokens: string[]) => {
    const haystack = normalize(text);
    const at = Math.min(...tokens.map((t) => haystack.indexOf(t)).filter((i) => i >= 0));
    if (!Number.isFinite(at)) {
        return text.length > SNIPPET_AFTER ? text.slice(0, SNIPPET_AFTER).replace(/\s+\S*$/, "") + "…" : text;
    }
    let start = Math.max(0, at - SNIPPET_BEFORE);
    let end = Math.min(text.length, at + SNIPPET_AFTER);
    if (start > 0) start = text.indexOf(" ", start) + 1 || start;
    if (end < text.length) end = text.lastIndexOf(" ", end) > at ? text.lastIndexOf(" ", end) : end;
    return `${start > 0 ? "…" : ""}${text.slice(start, end).trim()}${end < text.length ? "…" : ""}`;
};

/**
 * Every word typed must appear somewhere in the article. Where it appears
 * decides the rank: the title counts most, then the slug, section headings,
 * the summary, the section name and finally the body. A word that starts the
 * title, or a word in it, scores a little more than one inside a word.
 */
const search = (index: HelpSearchEntry[], query: string): HelpSearchResult[] => {
    const tokens = tokenize(query);
    if (tokens.length === 0) return [];

    const results: HelpSearchResult[] = [];
    for (const entry of index) {
        const title = normalize(entry.title);
        // The slug names the topic in a word or two ("dictation" for "Dictate
        // your script"), so it ranks almost as high as the title.
        const slug = entry.slug.replace(/-/g, " ");
        const summary = normalize(entry.summary);
        const category = normalize(entry.category);
        const text = normalize(entry.text);
        const headings = entry.headings.map((h) => ({
            ...h,
            norm: normalize(h.text),
        }));

        let score = 0;
        let matchesAll = true;
        for (const token of tokens) {
            let best = 0;
            if (title.includes(token))
                best = Math.max(best, title.startsWith(token) || title.includes(` ${token}`) ? 12 : 10);
            if (slug.includes(token)) best = Math.max(best, 8);
            if (headings.some((h) => h.norm.includes(token))) best = Math.max(best, 6);
            if (summary.includes(token)) best = Math.max(best, 4);
            if (category.includes(token)) best = Math.max(best, 3);
            if (best === 0 && text.includes(token)) best = 1;
            if (best === 0) {
                matchesAll = false;
                break;
            }
            score += best;
        }
        if (!matchesAll) continue;

        // Point at the section that matches most of the words, if the title doesn't already.
        const titleHits = tokens.filter((t) => title.includes(t)).length;
        const bestHeading = headings
            .map((h) => ({
                h,
                hits: tokens.filter((t) => h.norm.includes(t)).length,
            }))
            .sort((a, b) => b.hits - a.hits)[0];
        const useHeading = bestHeading && bestHeading.hits > 0 && bestHeading.hits > titleHits;

        results.push({
            entry,
            anchor: useHeading ? bestHeading.h.id : undefined,
            section: useHeading ? bestHeading.h.text : undefined,
            snippet: snippetAround(entry.text, tokens),
            score,
        });
    }

    return results
        .sort((a, b) => b.score - a.score || a.entry.title.localeCompare(b.entry.title))
        .slice(0, MAX_RESULTS);
};

/*
 * Typo tolerance. Only used when the words as typed find nothing: each word
 * that appears in no article is swapped for the closest word that does —
 * one letter off for short words, two for long ones — preferring the most
 * common candidate, and the search runs again with that.
 */

/** Every word in the index, with how often it appears. Built once per index. */
const vocabularies = new WeakMap<HelpSearchEntry[], Map<string, number>>();

const vocabularyOf = (index: HelpSearchEntry[]) => {
    let vocab = vocabularies.get(index);
    if (!vocab) {
        vocab = new Map();
        for (const entry of index) {
            const all = [
                entry.title,
                entry.summary,
                entry.category,
                entry.text,
                ...entry.headings.map((h) => h.text),
            ].join(" ");
            for (const word of normalize(all).split(/[^\p{L}\p{N}']+/u)) {
                if (word.length > 2) vocab.set(word, (vocab.get(word) ?? 0) + 1);
            }
        }
        vocabularies.set(index, vocab);
    }
    return vocab;
};

/** Edit distance between `a` and `b`, or `max + 1` as soon as it's known to exceed `max`. */
const distance = (a: string, b: string, max: number) => {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        const row = [i];
        let best = i;
        for (let j = 1; j <= b.length; j++) {
            row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
            best = Math.min(best, row[j]);
        }
        if (best > max) return max + 1;
        prev = row;
    }
    return prev[b.length];
};

/** The query with each word no article contains replaced by its nearest known word; null if nothing changed. */
const correctQuery = (index: HelpSearchEntry[], query: string): string | null => {
    const vocab = vocabularyOf(index);
    let changed = false;
    const corrected = tokenize(query).map((word) => {
        if (word.length < 4 || [...vocab.keys()].some((known) => known.includes(word))) return word;
        const max = word.length >= 8 ? 2 : 1;
        let best: { word: string; dist: number; count: number } | null = null;
        for (const [known, count] of vocab) {
            const d = distance(word, known, max);
            if (d > max) continue;
            if (!best || d < best.dist || (d === best.dist && count > best.count))
                best = { word: known, dist: d, count };
        }
        if (!best) return word;
        changed = true;
        return best.word;
    });
    return changed ? corrected.join(" ") : null;
};

/** Results for `query`, falling back to a typo-corrected query when it finds nothing. */
export const searchHelp = (
    index: HelpSearchEntry[],
    query: string,
): { results: HelpSearchResult[]; correctedTo?: string } => {
    const results = search(index, query);
    if (results.length > 0) return { results };
    const corrected = correctQuery(index, query);
    if (!corrected) return { results };
    const retried = search(index, corrected);
    return retried.length > 0 ? { results: retried, correctedTo: corrected } : { results };
};

/** `text` cut into runs, `marked` where a search word matches, for wrapping in <mark>. */
export const highlightRuns = (text: string, query: string): { text: string; marked: boolean }[] => {
    const tokens = tokenize(query);
    const norm = normalize(text);
    // Accent stripping keeps one character per character (see normalize), so
    // positions in `norm` map onto `text`; anything else is left unmarked.
    if (tokens.length === 0 || norm.length !== text.length) return [{ text, marked: false }];
    const marks = new Array<boolean>(text.length).fill(false);
    for (const token of tokens) {
        for (let i = norm.indexOf(token); i >= 0; i = norm.indexOf(token, i + 1)) {
            for (let j = i; j < i + token.length; j++) marks[j] = true;
        }
    }
    const runs: { text: string; marked: boolean }[] = [];
    let i = 0;
    while (i < text.length) {
        const start = i;
        const marked = marks[i];
        while (i < text.length && marks[i] === marked) i++;
        runs.push({ text: text.slice(start, i), marked });
    }
    return runs;
};
