import z from "zod";

/**
 * The knowledge base is written and built in `landing/` and served from
 * `scenarly.com/help`. Next to its pages, that build writes a JSON index and one
 * JSON file per article, which this module fetches for the dashboard's Help tab.
 *
 * The schemas below are the contract with `landing/lib/help.ts`, which cannot
 * import them (each Docker build only sees its own folder). The files arrive
 * over the network, so they are checked here rather than trusted.
 *
 * Slugs are permanent: released builds link to them, so an article that moves
 * keeps answering at its old slug.
 */

const ArticleSummarySchema = z.object({
    slug: z.string().regex(/^[a-z0-9-]+$/),
    title: z.string(),
    summary: z.string(),
    category: z.string(),
});

const IndexSchema = z.object({
    version: z.literal(1),
    articles: z.array(ArticleSummarySchema),
});

const ArticleSchema = ArticleSummarySchema.extend({
    html: z.string(),
});

export type HelpArticleSummary = z.infer<typeof ArticleSummarySchema>;
export type HelpIndex = z.infer<typeof IndexSchema>;
export type HelpArticle = z.infer<typeof ArticleSchema>;

/**
 * Where the knowledge base lives. The web app shares scenarly.com with it; the
 * Tauri shells reach it through the same absolute URL. In development the app
 * does not serve /help: the landing dev server does, on its own port
 * (`cd landing && npm run dev`), so that is the default there.
 * `NEXT_PUBLIC_HELP_URL` overrides both.
 */
const DEFAULT_HELP_URL =
    process.env.NODE_ENV === "development"
        ? "http://localhost:3001/help"
        : `${process.env.NEXT_PUBLIC_API_URL || "http://localhost:3000"}/help`;

export const HELP_BASE_URL = (process.env.NEXT_PUBLIC_HELP_URL || DEFAULT_HELP_URL).replace(/\/+$/, "");

export const helpPageUrl = (slug?: string) => (slug ? `${HELP_BASE_URL}/${slug}` : HELP_BASE_URL);

/**
 * A failed help request, shaped like the app's API errors (`status`,
 * `isNetworkError`) so the global SWR config knows not to retry a 404 or an
 * unreachable site.
 */
class HelpRequestError extends Error {
    status: number;
    isNetworkError: boolean;

    constructor(message: string, status: number, isNetworkError = false) {
        super(message);
        this.status = status;
        this.isNetworkError = isNetworkError;
    }
}

/** The article was not found: removed, or a slug this build knows and the site no longer has. */
export class HelpArticleMissingError extends HelpRequestError {
    constructor(url: string) {
        super(`Help article not found: ${url}`, 404);
    }
}

export const fetchHelpJson = async (url: string) => {
    let res: Response;
    try {
        // `no-cache` revalidates with the server every time (cheap: nginx
        // answers 304) so an edited article shows up on the next open.
        res = await fetch(url, { cache: "no-cache" });
    } catch {
        throw new HelpRequestError("Help unreachable", 0, true);
    }
    if (res.status === 404) throw new HelpArticleMissingError(url);
    if (!res.ok) throw new HelpRequestError(`Help request failed: ${res.status}`, res.status);
    return res.json();
};

export const fetchHelpIndex = async (): Promise<HelpIndex> =>
    IndexSchema.parse(await fetchHelpJson(`${HELP_BASE_URL}/index.json`));

export const fetchHelpArticle = async (slug: string): Promise<HelpArticle> =>
    ArticleSchema.parse(await fetchHelpJson(`${HELP_BASE_URL}/articles/${encodeURIComponent(slug)}.json`));

/*
 * Last copy of each file seen, so the tab opens at once and keeps showing what
 * was already read when offline. A convenience only: storage can be missing or
 * throw (private windows, cleared site data), and then the tab just fetches.
 */

const CACHE_PREFIX = "scenarly:help:";

const INDEX_KEY = "index";
const articleKey = (slug: string) => `article:${slug}`;

export const readHelpCache = <T>(key: string, schema: z.ZodType<T>): T | undefined => {
    try {
        const raw = localStorage.getItem(CACHE_PREFIX + key);
        if (!raw) return undefined;
        const parsed = schema.safeParse(JSON.parse(raw));
        return parsed.success ? parsed.data : undefined;
    } catch {
        return undefined;
    }
};

export const writeHelpCache = (key: string, value: unknown) => {
    try {
        localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(value));
    } catch {
        // Full or blocked storage: the next open simply fetches again.
    }
};

const forgetCache = (key: string) => {
    try {
        localStorage.removeItem(CACHE_PREFIX + key);
    } catch {
        // Nothing to clean up if storage is unavailable.
    }
};

export const readCachedIndex = () => readHelpCache(INDEX_KEY, IndexSchema);
export const cacheIndex = (index: HelpIndex) => writeHelpCache(INDEX_KEY, index);

export const readCachedArticle = (slug: string) => readHelpCache(articleKey(slug), ArticleSchema);
export const cacheArticle = (article: HelpArticle) => writeHelpCache(articleKey(article.slug), article);
export const forgetArticle = (slug: string) => forgetCache(articleKey(slug));

/**
 * The article HTML, made safe to put in the app and pointed at the site: links
 * and images written relative to the knowledge base resolve against it, and
 * links to other articles are tagged so the tab can open them in place.
 * Client-only (DOMPurify needs the DOM).
 */
export const prepareArticleHtml = async (html: string): Promise<string> => {
    const { default: DOMPurify } = await import("dompurify");
    const fragment = DOMPurify.sanitize(html, {
        RETURN_DOM_FRAGMENT: true,
        FORBID_TAGS: ["style", "form", "input", "button", "iframe"],
        FORBID_ATTR: ["style"],
    });

    const base = `${HELP_BASE_URL}/`;
    const articlePath = new URL(base).pathname;

    fragment.querySelectorAll("img[src]").forEach((img) => {
        img.setAttribute("src", new URL(img.getAttribute("src")!, base).href);
        img.setAttribute("loading", "lazy");
    });

    fragment.querySelectorAll("a[href]").forEach((a) => {
        const raw = a.getAttribute("href")!;
        if (raw.startsWith("#")) return;
        const url = new URL(raw, base);
        a.setAttribute("href", url.href);
        const sameSite = url.origin === new URL(base).origin && url.pathname.startsWith(articlePath);
        const slug = sameSite ? url.pathname.slice(articlePath.length).replace(/\/+$/, "") : "";
        if (sameSite && /^[a-z0-9-]+$/.test(slug)) {
            a.setAttribute("data-help-slug", slug);
        } else {
            a.setAttribute("target", "_blank");
            a.setAttribute("rel", "noreferrer");
        }
    });

    const container = document.createElement("div");
    container.appendChild(fragment);
    return container.innerHTML;
};
