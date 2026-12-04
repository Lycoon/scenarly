"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";

import type { HelpSearchEntry } from "@lib/help";
import { helpBasePath, helpPagePath, type HelpLocale } from "@lib/help-locales";
import { HELP_UI } from "@lib/help-ui";
import styles from "./Help.module.css";

/*
 * Search over every help article, in the browser. The index (titles, summaries,
 * section headings and plain text, ~50 articles) is built with the site and
 * fetched once, the first time a search box is focused or typed in, so pages
 * that never search don't download it. Shared by every box on the page.
 *
 * The app's Help tab runs the same ranking, typo correction and highlighting
 * (src/lib/help/help-search.ts, which can't import this): change both together.
 */

const indexPromises = new Map<HelpLocale, Promise<HelpSearchEntry[]>>();

const loadIndex = (locale: HelpLocale) => {
    let promise = indexPromises.get(locale);
    if (!promise) {
        promise = fetch(`${helpBasePath(locale)}/search-index.json`)
            .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
            .catch((err) => {
                indexPromises.delete(locale); // let the next attempt try again
                throw err;
            });
        indexPromises.set(locale, promise);
    }
    return promise;
};

/**
 * Lower-case and without accents, so "resume" finds "résumé". NFD (not NFKD)
 * so compatibility characters such as "…" aren't expanded: the result keeps one
 * character per character of the input, which `highlight` relies on.
 */
const normalize = (s: string) =>
    s
        .toLowerCase()
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "");

type Result = {
    entry: HelpSearchEntry;
    href: string;
    /** The section the best match is in, when it's a heading rather than the article itself. */
    section?: string;
    snippet: string;
    score: number;
};

const MAX_RESULTS = 8;
// A little context before the first match and more after it, so the match is
// near the start of the snippet and survives the two-line cap in the sidebar.
const SNIPPET_BEFORE = 30;
const SNIPPET_AFTER = 160;

/** A short extract of `text` starting just before the first match, cut at word boundaries. */
const snippetAround = (text: string, tokens: string[]) => {
    const haystack = normalize(text);
    const at = Math.min(...tokens.map((t) => haystack.indexOf(t)).filter((i) => i >= 0));
    if (!Number.isFinite(at)) return text.slice(0, SNIPPET_AFTER).replace(/\s+\S*$/, "") + "…";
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
 * title, or a heading, scores a little more than one inside it.
 */
const search = (index: HelpSearchEntry[], query: string, locale: HelpLocale): Result[] => {
    const tokens = normalize(query).split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return [];

    const results: Result[] = [];
    for (const entry of index) {
        const title = normalize(entry.title);
        // The slug names the topic in a word or two ("dictation" for "Dictate
        // your script"), so it ranks almost as high as the title.
        const slug = entry.slug.replace(/-/g, " ");
        const summary = normalize(entry.summary);
        const category = normalize(entry.category);
        const text = normalize(entry.text);
        const headings = entry.headings.map((h) => ({ ...h, norm: normalize(h.text) }));

        let score = 0;
        let matchesAll = true;
        for (const token of tokens) {
            let best = 0;
            if (title.includes(token)) best = Math.max(best, title.startsWith(token) || title.includes(` ${token}`) ? 12 : 10);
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
            .map((h) => ({ h, hits: tokens.filter((t) => h.norm.includes(t)).length }))
            .sort((a, b) => b.hits - a.hits)[0];
        const useHeading = bestHeading && bestHeading.hits > 0 && bestHeading.hits > titleHits;

        results.push({
            entry,
            href: `${helpPagePath(locale, entry.slug)}${useHeading ? `#${bestHeading.h.id}` : ""}`,
            section: useHeading ? bestHeading.h.text : undefined,
            snippet: snippetAround(entry.text, tokens),
            score,
        });
    }

    return results.sort((a, b) => b.score - a.score || a.entry.title.localeCompare(b.entry.title)).slice(0, MAX_RESULTS);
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
            const all = [entry.title, entry.summary, entry.category, entry.text, ...entry.headings.map((h) => h.text)].join(" ");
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
    const words = normalize(query).split(/\s+/).filter(Boolean);
    let changed = false;
    const corrected = words.map((word) => {
        if (word.length < 4 || [...vocab.keys()].some((known) => known.includes(word))) return word;
        const max = word.length >= 8 ? 2 : 1;
        let best: { word: string; dist: number; count: number } | null = null;
        for (const [known, count] of vocab) {
            const d = distance(word, known, max);
            if (d > max) continue;
            if (!best || d < best.dist || (d === best.dist && count > best.count)) best = { word: known, dist: d, count };
        }
        if (!best) return word;
        changed = true;
        return best.word;
    });
    return changed ? corrected.join(" ") : null;
};

/** Results for `query`, falling back to a typo-corrected query when it finds nothing. */
const searchWithCorrection = (
    index: HelpSearchEntry[],
    query: string,
    locale: HelpLocale,
): { results: Result[]; correctedTo?: string } => {
    const results = search(index, query, locale);
    if (results.length > 0) return { results };
    const corrected = correctQuery(index, query);
    if (!corrected) return { results };
    const retried = search(index, corrected, locale);
    return retried.length > 0 ? { results: retried, correctedTo: corrected } : { results };
};

/** `text` with every occurrence of the search words wrapped in <mark>. */
const highlight = (text: string, query: string): ReactNode => {
    const tokens = normalize(query).split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return text;
    const norm = normalize(text);
    // Accent stripping keeps one character per character (see normalize), so
    // positions in `norm` map onto `text`; anything else is left unmarked.
    if (norm.length !== text.length) return text;
    const marks = new Array<boolean>(text.length).fill(false);
    for (const token of tokens) {
        for (let i = norm.indexOf(token); i >= 0; i = norm.indexOf(token, i + 1)) {
            for (let j = i; j < i + token.length; j++) marks[j] = true;
        }
    }
    const parts: ReactNode[] = [];
    let i = 0;
    while (i < text.length) {
        const start = i;
        const marked = marks[i];
        while (i < text.length && marks[i] === marked) i++;
        const chunk = text.slice(start, i);
        parts.push(marked ? <mark key={start}>{chunk}</mark> : chunk);
    }
    return parts;
};

type Props = {
    /** `hero`: the large box on the /help index. `compact`: the sidebar and phone box. */
    variant?: "hero" | "compact";
    locale?: HelpLocale;
};

export default function HelpSearch({ variant = "compact", locale = "en" }: Props) {
    const ui = HELP_UI[locale];
    const router = useRouter();
    const inputRef = useRef<HTMLInputElement>(null);
    const listId = useId();
    const [query, setQuery] = useState("");
    const [index, setIndex] = useState<HelpSearchEntry[] | null>(null);
    const [failed, setFailed] = useState(false);
    const [active, setActive] = useState(0);

    const ensureIndex = useCallback(() => {
        if (index) return;
        loadIndex(locale)
            .then((data) => {
                setIndex(data);
                setFailed(false);
            })
            .catch(() => setFailed(true));
    }, [index, locale]);

    const { results, correctedTo } = useMemo(
        () => (index ? searchWithCorrection(index, query, locale) : { results: [] as Result[], correctedTo: undefined }),
        [index, query, locale],
    );
    // What the results actually matched, for highlighting.
    const matched = correctedTo ?? query;
    const searching = query.trim().length > 0;

    // "/" or ⌘K / Ctrl+K focuses the search box that's on screen (the page can
    // hold two: the sidebar one and the phone one, only one of them visible).
    useEffect(() => {
        const onKey = (e: globalThis.KeyboardEvent) => {
            const input = inputRef.current;
            if (!input || input.offsetParent === null) return;
            const typing = (e.target as HTMLElement)?.closest?.("input, textarea, [contenteditable=true]");
            const isShortcut = (e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing);
            if (!isShortcut) return;
            e.preventDefault();
            input.focus();
            input.select();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, []);

    const clear = () => {
        setQuery("");
        setActive(0);
        inputRef.current?.focus();
    };

    const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "ArrowDown" && results.length > 0) {
            e.preventDefault();
            setActive((i) => (i + 1) % results.length);
        } else if (e.key === "ArrowUp" && results.length > 0) {
            e.preventDefault();
            setActive((i) => (i - 1 + results.length) % results.length);
        } else if (e.key === "Enter" && results[active]) {
            e.preventDefault();
            router.push(results[active].href);
            setQuery("");
        } else if (e.key === "Escape") {
            if (query) setQuery("");
            else inputRef.current?.blur();
        }
    };

    return (
        <div
            className={`${styles.search} ${variant === "hero" ? styles.searchHero : ""}`}
            // Lets the surrounding layout swap its own list out while results show (see Help.module.css).
            data-search-active={searching ? "" : undefined}
        >
            <div className={styles.searchField}>
                <Search size={variant === "hero" ? 20 : 16} className={styles.searchIcon} aria-hidden />
                <input
                    ref={inputRef}
                    type="search"
                    className={styles.searchInput}
                    placeholder={variant === "hero" ? ui.searchPlaceholderHero : ui.searchPlaceholderCompact}
                    aria-label={ui.searchAriaLabel}
                    role="combobox"
                    aria-expanded={searching}
                    aria-controls={listId}
                    aria-autocomplete="list"
                    aria-activedescendant={searching && results[active] ? `${listId}-${active}` : undefined}
                    value={query}
                    onFocus={ensureIndex}
                    onChange={(e) => {
                        ensureIndex();
                        setQuery(e.target.value);
                        setActive(0);
                    }}
                    onKeyDown={onKeyDown}
                    autoComplete="off"
                    spellCheck={false}
                />
                {query ? (
                    <button type="button" className={styles.searchClear} onClick={clear} aria-label={ui.searchClear}>
                        <X size={14} />
                    </button>
                ) : (
                    <kbd className={styles.searchHint} aria-hidden>
                        /
                    </kbd>
                )}
            </div>

            {searching && (
                <div className={styles.searchResults}>
                    {failed ? (
                        <p className={styles.searchEmpty}>{ui.searchFailed}</p>
                    ) : !index ? (
                        <p className={styles.searchEmpty}>{ui.searching}</p>
                    ) : results.length === 0 ? (
                        <p className={styles.searchEmpty}>
                            {ui.searchEmptyBeforeQuery}
                            {query.trim()}
                            {ui.searchEmptyAfterQuery}
                            <Link href={helpPagePath(locale, "contact-support")}>{ui.contactSupport}</Link>.
                        </p>
                    ) : (
                        <>
                        {correctedTo && (
                            <p className={styles.searchEmpty}>
                                {ui.showingResultsFor} <strong>{correctedTo}</strong>.
                            </p>
                        )}
                        <ul id={listId} role="listbox" aria-label={ui.searchResultsAriaLabel} className={styles.searchList}>
                            {results.map((result, i) => (
                                <li key={result.href} id={`${listId}-${i}`} role="option" aria-selected={i === active}>
                                    <Link
                                        href={result.href}
                                        className={`${styles.searchResult} ${i === active ? styles.searchResultActive : ""}`}
                                        onMouseEnter={() => setActive(i)}
                                        onClick={() => setQuery("")}
                                    >
                                        <span className={styles.searchResultTitle}>{highlight(result.entry.title, matched)}</span>
                                        <span className={styles.searchResultPath}>
                                            {result.entry.category}
                                            {result.section && <> › {highlight(result.section, matched)}</>}
                                        </span>
                                        <span className={styles.searchResultSnippet}>{highlight(result.snippet, matched)}</span>
                                    </Link>
                                </li>
                            ))}
                        </ul>
                        </>
                    )}
                </div>
            )}
        </div>
    );
}
