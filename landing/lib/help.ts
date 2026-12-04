import fs from "fs";
import path from "path";
import { Marked, type Tokens } from "marked";

/**
 * The knowledge base: Markdown files in `content/help/<locale>/<slug>.md`, read
 * at build time. They become the /help (English) and /help/<locale> pages and,
 * for the app's Help tab, `/help[/<locale>]/index.json`,
 * `/help[/<locale>]/search-index.json`, and `/help[/<locale>]/articles/<slug>.json`.
 *
 * The JSON shape is a contract with the app's `src/lib/help/help-content.ts`,
 * which validates it on arrival. Change both together; CI checks that this
 * build's output still passes the app's schema.
 *
 * Slugs are permanent: released app builds link to them. Rename an article's
 * title freely, but keep its file name.
 *
 * Front matter, between `---` lines at the top of the file:
 *   title:    shown in lists and as the heading
 *   summary:  one line under the title in lists
 *   category: articles are grouped by it, in order of first appearance
 *   order:    sort key across the whole list (lower first)
 */

import {
    HELP_LOCALES,
    HELP_LOCALE_LABELS,
    helpBasePath,
    helpPagePath,
    isHelpLocale,
    type HelpLocale,
} from "./help-locales";

export { HELP_LOCALES, HELP_LOCALE_LABELS, helpBasePath, helpPagePath, isHelpLocale, type HelpLocale };

export type HelpArticleSummary = { slug: string; title: string; summary: string; category: string };
export type HelpArticle = HelpArticleSummary & { html: string };
export type HelpIndex = { version: 1; articles: HelpArticleSummary[] };

const HELP_ROOT = path.join(process.cwd(), "content", "help");
const contentDir = (locale: HelpLocale) => path.join(HELP_ROOT, locale);

// Folders (and locale prefixes) that sit next to the article pages under /help and so cannot be slugs.
const RESERVED_SLUGS = new Set<string>(["articles", "images", "index", "search-index", ...HELP_LOCALES]);
const SLUG = /^[a-z0-9-]+$/;

/** A section heading of an article, for the sidebar's "on this page" links. */
export type HelpHeading = { id: string; text: string };

type Parsed = HelpArticle & { order: number; headings: HelpHeading[] };

/** Heading text without its Markdown: `**bold**`, `` `code` ``, `[link](url)`. */
const plainText = (markdown: string) =>
    markdown
        .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/[*_`]/g, "")
        .trim();

const slugify = (text: string) =>
    text
        .toLowerCase()
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^\p{L}\p{N}]+/gu, "-")
        .replace(/^-+|-+$/g, "") || "section";

/**
 * Markdown → HTML for one article, giving every heading an `id` so the
 * sidebar (and anyone sharing a link) can point at a section, and collecting
 * the `##` headings as the article's outline. Ids are unique within the
 * article; a repeated heading gets `-2`, `-3`…
 */
const renderArticle = (markdown: string, locale: HelpLocale): { html: string; headings: HelpHeading[] } => {
    const headings: HelpHeading[] = [];
    const used = new Map<string, number>();
    const renderer = new Marked({ gfm: true, async: false });
    renderer.use({
        renderer: {
            heading(this: { parser: { parseInline: (tokens: Tokens.Heading["tokens"]) => string } }, token: Tokens.Heading) {
                const text = plainText(token.text);
                const base = slugify(text);
                const count = (used.get(base) ?? 0) + 1;
                used.set(base, count);
                const id = count === 1 ? base : `${base}-${count}`;
                if (token.depth === 2) headings.push({ id, text });
                return `<h${token.depth} id="${id}">${this.parser.parseInline(token.tokens)}</h${token.depth}>\n`;
            },
        },
    });
    let html = renderer.parse(markdown) as string;

    // Localized articles use the same `/help/<slug>` links as English; point
    // internal article links at `/help/<locale>/<slug>` when rendering non-English.
    if (locale !== "en") {
        html = html.replace(
            /href="\/help\/(?!images\/|articles\/)([a-z0-9-]+)((?:#[^"]*)?)"/g,
            (_match, targetSlug: string, hash: string) =>
                RESERVED_SLUGS.has(targetSlug)
                    ? `href="/help/${targetSlug}${hash}"`
                    : `href="/help/${locale}/${targetSlug}${hash}"`,
        );
    }

    return { html, headings };
};

const parseFrontMatter = (raw: string, file: string) => {
    const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(raw);
    if (!match) throw new Error(`${file}: missing front matter`);
    const fields: Record<string, string> = {};
    for (const line of match[1].split(/\r?\n/)) {
        if (!line.trim()) continue;
        const sep = line.indexOf(":");
        if (sep === -1) throw new Error(`${file}: bad front matter line "${line}"`);
        fields[line.slice(0, sep).trim()] = line.slice(sep + 1).trim().replace(/^"(.*)"$/, "$1");
    }
    return { fields, body: raw.slice(match[0].length) };
};

const parseArticleFile = (dir: string, file: string, locale: HelpLocale): Parsed => {
    const slug = path.basename(file, ".md");
    if (!SLUG.test(slug) || RESERVED_SLUGS.has(slug)) throw new Error(`${file}: "${slug}" is not a valid slug`);

    const { fields, body } = parseFrontMatter(fs.readFileSync(path.join(dir, file), "utf8"), file);
    for (const key of ["title", "category"]) {
        if (!fields[key]) throw new Error(`${file}: front matter needs a "${key}"`);
    }

    // Content is ours and trusted at build time; the app sanitizes it again on arrival.
    const { html, headings } = renderArticle(body, locale);

    return {
        slug,
        title: fields.title,
        summary: fields.summary ?? "",
        category: fields.category,
        order: Number(fields.order ?? 1000),
        html,
        headings,
    };
};

const cache = new Map<HelpLocale, Parsed[]>();

/** Every article for `locale`, in display order, falling back to English if any slug isn't translated yet. Read once per build. */
const loadAll = (locale: HelpLocale = "en"): Parsed[] => {
    const existing = cache.get(locale);
    if (existing) return existing;

    const dir = contentDir(locale);
    const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".md")) : [];
    const parsedBySlug = new Map<string, Parsed>();
    for (const file of files) {
        const parsed = parseArticleFile(dir, file, locale);
        parsedBySlug.set(parsed.slug, parsed);
    }

    if (locale !== "en") {
        for (const fallback of loadAll("en")) {
            if (!parsedBySlug.has(fallback.slug)) {
                parsedBySlug.set(fallback.slug, fallback);
            }
        }
    }

    const sorted = [...parsedBySlug.values()].sort(
        (a, b) => a.order - b.order || a.title.localeCompare(b.title, locale),
    );
    cache.set(locale, sorted);
    return sorted;
};

const summarize = ({ slug, title, summary, category }: Parsed): HelpArticleSummary => ({ slug, title, summary, category });

export const getHelpIndex = (locale: HelpLocale = "en"): HelpIndex => ({
    version: 1,
    articles: loadAll(locale).map(summarize),
});

export const getHelpSlugs = (locale: HelpLocale = "en") => loadAll(locale).map((a) => a.slug);

export const getHelpArticle = (slug: string, locale: HelpLocale = "en"): HelpArticle | null => {
    const found = loadAll(locale).find((a) => a.slug === slug);
    if (!found) return null;
    // The JSON contract with the app is exactly HelpArticle: the build-only
    // fields stay here.
    const { order: _order, headings: _headings, ...article } = found;
    return article;
};

/**
 * One article as the /help search sees it (see components/home/help/HelpSearch),
 * and the app's Help tab: a contract with src/lib/help/help-search.ts.
 */
export type HelpSearchEntry = {
    slug: string;
    title: string;
    summary: string;
    category: string;
    headings: HelpHeading[];
    /** The article's text without markup, for matching and result snippets. */
    text: string;
};

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " };

/** Tags that sit inside a line of text: removed without leaving a gap, so "<strong>History</strong>:" reads "History:". */
const INLINE_TAGS = /<\/?(strong|em|b|i|u|code|kbd|a|mark|span|s|del|sup|sub)\b[^>]*>/gi;

/** Readable text of an article's HTML: tags dropped, the common entities decoded. */
const htmlToText = (html: string) =>
    html
        .replace(INLINE_TAGS, "")
        .replace(/<[^>]+>/g, " ")
        .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, name: string) => ENTITIES[name])
        .replace(/\s+/g, " ")
        .replace(/\s+([,.;:!?)])/g, "$1")
        .trim();

/**
 * Everything the search needs, for every article. Served as
 * /help[/<locale>]/search-index.json and fetched the first time someone uses
 * the search, so the pages themselves don't carry it.
 */
export const getHelpSearchIndex = (locale: HelpLocale = "en"): HelpSearchEntry[] =>
    loadAll(locale).map(({ slug, title, summary, category, headings, html }) => ({
        slug,
        title,
        summary,
        category,
        headings,
        text: htmlToText(html),
    }));

/** The `##` sections of an article, in order, for its outline in the sidebar. */
export const getHelpHeadings = (slug: string, locale: HelpLocale = "en"): HelpHeading[] =>
    loadAll(locale).find((a) => a.slug === slug)?.headings ?? [];

/** Articles grouped by category, in order of each category's first article. */
export const getHelpGroups = (locale: HelpLocale = "en") => {
    const groups = new Map<string, HelpArticleSummary[]>();
    for (const article of getHelpIndex(locale).articles) {
        groups.set(article.category, [...(groups.get(article.category) ?? []), article]);
    }
    return [...groups];
};
