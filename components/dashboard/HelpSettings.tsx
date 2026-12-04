"use client";

import {
    FormEvent,
    Fragment,
    KeyboardEvent,
    MouseEvent,
    useContext,
    useEffect,
    useId,
    useMemo,
    useRef,
    useState,
} from "react";
import useSWR from "swr";
import { useLocale, useTranslations } from "next-intl";
import {
    ArrowLeft,
    BookOpen,
    ChevronRight,
    CircleAlert,
    ExternalLink,
    Globe,
    Loader2,
    LogIn,
    MessageCircle,
    RotateCw,
    Search,
    Send,
    WifiOff,
    X,
} from "lucide-react";
import { isTauri } from "@tauri-apps/api/core";

import { DashboardContext } from "@src/context/DashboardContext";
import { ProjectContext } from "@src/context/ProjectContext";
import { useCookieUser } from "@src/lib/utils/hooks";
import { openExternal } from "@src/lib/utils/open-external";
import { buildId, platformLabel } from "@src/lib/utils/diagnostics";
import { sendSupportRequest, SupportRequestResult } from "@src/lib/utils/requests";
import { SUPPORT_CATEGORIES, SUPPORT_MESSAGE_MAX, SupportCategory } from "@src/lib/support";
import {
    cacheArticle,
    cacheIndex,
    fetchHelpArticle,
    fetchHelpIndex,
    forgetArticle,
    HELP_LOCALES,
    HELP_LOCALE_LABELS,
    HelpArticleMissingError,
    HelpArticleSummary,
    HelpIndex,
    HelpLocale,
    helpPageUrl,
    prepareArticleHtml,
    readCachedArticle,
    readCachedIndex,
    resolveHelpLocale,
} from "@src/lib/help/help-content";
import {
    cacheSearchIndex,
    fetchHelpSearchIndex,
    highlightRuns,
    readCachedSearchIndex,
    searchHelp,
    searchIndexFromList,
} from "@src/lib/help/help-search";
import Dropdown from "@components/utils/Dropdown";
import ExternalAnchor from "@components/utils/ExternalAnchor";
import FormInfo from "@components/utils/FormInfo";

import form from "../utils/Form.module.css";
import shared from "./project/ProjectSettings.module.css";
import styles from "./HelpSettings.module.css";

const SITE_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3000";

/** Articles grouped by category, in the order the index lists them. */
const groupByCategory = (articles: HelpArticleSummary[]) => {
    const groups = new Map<string, HelpArticleSummary[]>();
    for (const article of articles) {
        const group = groups.get(article.category) ?? [];
        group.push(article);
        groups.set(article.category, group);
    }
    return [...groups];
};

type OpenArticle = (slug: string, anchor?: string) => void;

/** `text` with the words of `query` it contains wrapped in <mark>. */
const Highlight = ({ text, query }: { text: string; query: string }) => (
    <>
        {highlightRuns(text, query).map((run, i) =>
            run.marked ? <mark key={i}>{run.text}</mark> : <Fragment key={i}>{run.text}</Fragment>,
        )}
    </>
);

const HELP_LANGUAGE_OPTIONS = HELP_LOCALES.map((code) => ({
    value: code,
    label: HELP_LOCALE_LABELS[code],
    triggerLabel: (
        <span className={styles.langTriggerLabel}>
            <Globe size={14} aria-hidden />
            <span>{HELP_LOCALE_LABELS[code]}</span>
        </span>
    ),
}));

const HelpLanguagePicker = ({
    locale,
    onChange,
}: {
    locale: HelpLocale;
    onChange: (next: HelpLocale) => void;
}) => (
    <div className={styles.langPickerWrap}>
        <Dropdown
            value={locale}
            onChange={(value) => onChange(value as HelpLocale)}
            options={HELP_LANGUAGE_OPTIONS}
            className={styles.langBtn}
            menuClassName={styles.langMenu}
            fitContent
        />
    </div>
);

/**
 * The search box over the article list, the same search as on scenarly.com/help
 * (see help-search.ts). Its index is fetched the first time the box is used and
 * saved for offline; without it, the search falls back to titles and summaries
 * from the article list. While a query is typed, the results replace the list.
 */
const HelpSearch = ({
    locale,
    list,
    query,
    onQueryChange,
    onOpen,
}: {
    locale: HelpLocale;
    list: HelpIndex | undefined;
    query: string;
    onQueryChange: (query: string) => void;
    onOpen: OpenArticle;
}) => {
    const t = useTranslations("help");
    const listId = useId();
    const inputRef = useRef<HTMLInputElement>(null);
    const [active, setActive] = useState(0);
    // Nothing is fetched until the box is focused or typed in.
    const [wanted, setWanted] = useState(false);
    const cached = useMemo(() => readCachedSearchIndex(locale), [locale]);
    const {
        data: fullIndex,
        error,
        isValidating,
        mutate,
    } = useSWR(wanted ? ["help:search-index", locale] : null, () => fetchHelpSearchIndex(locale), {
        fallbackData: cached,
        revalidateOnFocus: false,
        onSuccess: (data) => cacheSearchIndex(data, locale),
    });

    const fallbackIndex = useMemo(() => (list ? searchIndexFromList(list) : undefined), [list]);
    const index = fullIndex ?? (error ? fallbackIndex : undefined);

    const { results, correctedTo } = useMemo(
        () => (index ? searchHelp(index, query) : { results: [], correctedTo: undefined }),
        [index, query],
    );
    // What the results actually matched, for highlighting.
    const matched = correctedTo ?? query;
    const searching = query.trim().length > 0;

    const open = (i: number) => {
        const result = results[i];
        if (result) onOpen(result.entry.slug, result.anchor);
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
            open(active);
        } else if (e.key === "Escape" && query) {
            // Clears the box first; a second Escape reaches the dashboard and closes it.
            e.preventDefault();
            e.stopPropagation();
            onQueryChange("");
        }
    };

    const clear = () => {
        onQueryChange("");
        setActive(0);
        inputRef.current?.focus();
    };

    let body = null;
    if (searching) {
        if (!index && error) {
            const offline = (error as { isNetworkError?: boolean }).isNetworkError;
            body = (
                <div className={styles.notice}>
                    {offline ? (
                        <WifiOff size={18} className={styles.noticeIcon} />
                    ) : (
                        <CircleAlert size={18} className={styles.noticeIcon} />
                    )}
                    <div className={styles.noticeBody}>
                        <p className={styles.noticeText}>{t("searchFailed")}</p>
                        <button className={styles.smallBtn} onClick={() => void mutate()} disabled={isValidating}>
                            <RotateCw size={14} className={isValidating ? styles.spin : undefined} />
                            {t("retry")}
                        </button>
                    </div>
                </div>
            );
        } else if (!index) {
            body = (
                <div className={styles.notice}>
                    <Loader2 size={18} className={`${styles.noticeIcon} ${styles.spin}`} />
                    <p className={styles.noticeText}>{t("searchLoading")}</p>
                </div>
            );
        } else if (results.length === 0) {
            body = (
                <div className={styles.notice}>
                    <Search size={18} className={styles.noticeIcon} />
                    <p className={styles.noticeText}>{t("searchEmpty", { query: query.trim() })}</p>
                </div>
            );
        } else {
            body = (
                <>
                    {correctedTo && (
                        <p className={styles.searchCorrected}>
                            {t.rich("searchCorrected", {
                                query: correctedTo,
                                strong: (chunks) => <strong>{chunks}</strong>,
                            })}
                        </p>
                    )}
                    <ul id={listId} role="listbox" aria-label={t("searchResults")} className={styles.card}>
                        {results.map((result, i) => (
                            <li
                                key={`${result.entry.slug}#${result.anchor ?? ""}`}
                                id={`${listId}-${i}`}
                                role="option"
                                aria-selected={i === active}
                                className={styles.searchItem}
                            >
                                <button
                                    className={`${styles.articleRow} ${i === active ? styles.articleRowActive : ""}`}
                                    onMouseEnter={() => setActive(i)}
                                    onClick={() => open(i)}
                                    tabIndex={-1}
                                >
                                    <span className={styles.articleText}>
                                        <span className={styles.articleTitle}>
                                            <Highlight text={result.entry.title} query={matched} />
                                        </span>
                                        <span className={styles.searchPath}>
                                            {result.entry.category}
                                            {result.section && (
                                                <>
                                                    {" › "}
                                                    <Highlight text={result.section} query={matched} />
                                                </>
                                            )}
                                        </span>
                                        <span className={styles.searchSnippet}>
                                            <Highlight text={result.snippet} query={matched} />
                                        </span>
                                    </span>
                                    <ChevronRight size={16} className={styles.muted} />
                                </button>
                            </li>
                        ))}
                    </ul>
                </>
            );
        }
    }

    return (
        <>
            <div className={styles.searchField}>
                <Search size={18} className={styles.searchIcon} aria-hidden />
                <input
                    ref={inputRef}
                    type="search"
                    className={styles.searchInput}
                    placeholder={t("searchPlaceholder")}
                    aria-label={t("searchPlaceholder")}
                    role="combobox"
                    aria-expanded={searching && results.length > 0}
                    aria-controls={listId}
                    aria-autocomplete="list"
                    aria-activedescendant={searching && results[active] ? `${listId}-${active}` : undefined}
                    value={query}
                    onFocus={() => setWanted(true)}
                    onChange={(e) => {
                        setWanted(true);
                        onQueryChange(e.target.value);
                        setActive(0);
                    }}
                    onKeyDown={onKeyDown}
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    enterKeyHint="search"
                />
                {query && (
                    <button type="button" className={styles.searchClear} onClick={clear} aria-label={t("searchClear")}>
                        <X size={16} />
                    </button>
                )}
            </div>
            {body}
        </>
    );
};

const ArticleList = ({
    locale,
    onLocaleChange,
    onOpen,
}: {
    locale: HelpLocale;
    onLocaleChange: (next: HelpLocale) => void;
    onOpen: OpenArticle;
}) => {
    const t = useTranslations("help");
    // Kept while an article is open (the list stays mounted), so "back" returns to the results.
    const [query, setQuery] = useState("");
    // Read whenever the selected Help locale changes: SWR shows it straight away and revalidates behind it.
    const cached = useMemo(() => readCachedIndex(locale), [locale]);
    const {
        data: index,
        error,
        isLoading,
        isValidating,
        mutate,
    } = useSWR(["help:index", locale], () => fetchHelpIndex(locale), {
        fallbackData: cached,
        revalidateOnFocus: false,
        onSuccess: (data) => cacheIndex(data, locale),
    });

    let body;
    if (query.trim()) {
        body = null; // the search shows its results instead
    } else if (index && index.articles.length > 0) {
        body = (
            <>
                {error && (
                    <div className={styles.notice}>
                        <WifiOff size={18} className={styles.noticeIcon} />
                        <p className={styles.noticeText}>{t("articlesSaved")}</p>
                    </div>
                )}
                {groupByCategory(index.articles).map(([category, articles]) => (
                    <div key={category} className={styles.group}>
                        <h4 className={styles.groupLabel}>{category}</h4>
                        <div className={styles.card}>
                            {articles.map((article) => (
                                <button
                                    key={article.slug}
                                    className={styles.articleRow}
                                    onClick={() => onOpen(article.slug)}
                                >
                                    <span className={styles.articleText}>
                                        <span className={styles.articleTitle}>{article.title}</span>
                                        {article.summary && (
                                            <span className={styles.articleSummary}>{article.summary}</span>
                                        )}
                                    </span>
                                    <ChevronRight size={16} className={styles.muted} />
                                </button>
                            ))}
                        </div>
                    </div>
                ))}
            </>
        );
    } else if (isLoading) {
        body = (
            <div className={styles.notice}>
                <Loader2 size={18} className={`${styles.noticeIcon} ${styles.spin}`} />
                <p className={styles.noticeText}>{t("articlesLoading")}</p>
            </div>
        );
    } else {
        // A network failure is "you're offline"; anything else (a 404, a bad
        // file) is on our side, and blaming the connection would mislead.
        const offline = (error as { isNetworkError?: boolean } | undefined)?.isNetworkError;
        const Icon = offline ? WifiOff : CircleAlert;
        body = (
            <div className={styles.notice}>
                <Icon size={18} className={styles.noticeIcon} />
                <div className={styles.noticeBody}>
                    <p className={styles.noticeText}>{offline ? t("articlesOffline") : t("articlesUnavailable")}</p>
                    <button className={styles.smallBtn} onClick={() => void mutate()} disabled={isValidating}>
                        <RotateCw size={14} className={isValidating ? styles.spin : undefined} />
                        {t("retry")}
                    </button>
                </div>
            </div>
        );
    }

    return (
        <section className={styles.section}>
            <div className={styles.articlesHeader}>
                <span className={shared.sectionTitle}>{t("articlesTitle")}</span>
                <HelpLanguagePicker locale={locale} onChange={onLocaleChange} />
            </div>
            <HelpSearch locale={locale} list={index} query={query} onQueryChange={setQuery} onOpen={onOpen} />
            {body}
            <div className={styles.card}>
                <ExternalAnchor href={helpPageUrl(undefined, locale)} className={styles.linkRow}>
                    <span className={styles.linkLabel}>
                        <BookOpen size={18} className={styles.muted} />
                        {t("browseAll")}
                    </span>
                    <ExternalLink size={16} className={styles.muted} />
                </ExternalAnchor>
            </div>
        </section>
    );
};

const ArticleView = ({
    locale,
    onLocaleChange,
    slug,
    anchor,
    onOpen,
    onBack,
}: {
    locale: HelpLocale;
    onLocaleChange: (next: HelpLocale) => void;
    slug: string;
    /** A section to scroll to once the article is shown (a search result's heading). */
    anchor?: string;
    onOpen: OpenArticle;
    onBack: () => void;
}) => {
    const t = useTranslations("help");
    const proseRef = useRef<HTMLDivElement>(null);
    const scrolledToAnchor = useRef(false);
    const cached = useMemo(() => readCachedArticle(slug, locale), [slug, locale]);
    const { data: article, error, isLoading } = useSWR(
        ["help:article", locale, slug],
        () => fetchHelpArticle(slug, locale),
        {
            fallbackData: cached,
            revalidateOnFocus: false,
            onSuccess: (data) => cacheArticle(data, locale),
            onError: (err) => {
                if (err instanceof HelpArticleMissingError) forgetArticle(slug, locale);
            },
        },
    );
    const missing = error instanceof HelpArticleMissingError;

    // Sanitizing is async (DOMPurify loads on demand), so it runs through SWR as
    // well, keyed on the HTML it was given.
    const { data: html } = useSWR(article && !missing ? ["help:html", article.html] : null, ([, raw]) =>
        prepareArticleHtml(raw),
    );

    // Once, when the body first shows: a later revalidation shouldn't yank the reader back.
    useEffect(() => {
        if (!anchor || html === undefined || scrolledToAnchor.current) return;
        scrolledToAnchor.current = true;
        proseRef.current?.querySelector(`#${CSS.escape(anchor)}`)?.scrollIntoView({ block: "start" });
    }, [anchor, html]);

    // Links to other articles open here; anything else leaves for the browser.
    const onContentClick = (e: MouseEvent<HTMLDivElement>) => {
        const anchor = (e.target as HTMLElement).closest("a");
        if (!anchor) return;
        const target = anchor.getAttribute("data-help-slug");
        if (target) {
            e.preventDefault();
            onOpen(target);
        } else if (isTauri() && anchor.href && !anchor.getAttribute("href")?.startsWith("#")) {
            e.preventDefault();
            void openExternal(anchor.href);
        }
    };

    let body;
    if (missing) {
        body = <p className={shared.helpText}>{t("articleMissing")}</p>;
    } else if (article) {
        body = (
            <>
                <h2 className={styles.articleHeading}>{article.title}</h2>
                {html !== undefined && (
                    <div
                        ref={proseRef}
                        className={styles.prose}
                        onClick={onContentClick}
                        dangerouslySetInnerHTML={{ __html: html }}
                    />
                )}
            </>
        );
    } else if (isLoading) {
        body = <p className={shared.helpText}>{t("articleLoading")}</p>;
    } else {
        body = <p className={shared.helpText}>{t("articleOffline")}</p>;
    }

    return (
        <section className={styles.section}>
            <div className={styles.articleBar}>
                <button className={styles.backBtn} onClick={onBack}>
                    <ArrowLeft size={16} />
                    {t("back")}
                </button>
                <div className={styles.articleBarActions}>
                    <HelpLanguagePicker locale={locale} onChange={onLocaleChange} />
                    {!missing && (
                        <ExternalAnchor href={helpPageUrl(slug, locale)} className={styles.externalLink}>
                            {t("openInBrowser")}
                            <ExternalLink size={14} />
                        </ExternalAnchor>
                    )}
                </div>
            </div>
            {body}
        </section>
    );
};

/**
 * "Still need help?", first thing on the Help tab so nobody has to scroll past
 * every article to reach support. Signed in, it opens the support form; signed
 * out, it offers sign-in or the website's contact form right here.
 */
const ContactCard = ({ onContact }: { onContact: () => void }) => {
    const t = useTranslations("help");
    const { user, isLoading: isUserLoading } = useCookieUser();
    const { setActiveTab } = useContext(DashboardContext);

    return (
        <div className={styles.contactCard}>
            <span className={styles.contactBadge}>
                <MessageCircle size={20} />
            </span>
            <div className={styles.contactBody}>
                <h3 className={styles.contactTitle}>{t("contactPromptTitle")}</h3>
                <p className={styles.noticeText}>{user ? t("contactPromptText") : t("signedOutHelp")}</p>
                {/* No actions until the auth state is known, so a click never
                    lands on the wrong path. */}
                {!isUserLoading && (
                    <div className={styles.inlineActions}>
                        {user ? (
                            <button className={shared.formBtn} onClick={onContact}>
                                <Send size={18} />
                                {t("contactTitle")}
                            </button>
                        ) : (
                            <>
                                <button className={shared.formBtn} onClick={() => setActiveTab("Auth")}>
                                    <LogIn size={18} />
                                    {t("signIn")}
                                </button>
                                <ExternalAnchor href={`${SITE_URL}/contact`} className={styles.externalLink}>
                                    {t("contactForm")}
                                    <ExternalLink size={14} />
                                </ExternalAnchor>
                            </>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};

const SupportForm = () => {
    const t = useTranslations("help");
    const locale = useLocale();
    const { user, isLoading: isUserLoading } = useCookieUser();
    const { projectId } = useContext(ProjectContext);

    const [category, setCategory] = useState<SupportCategory>("bug");
    const [message, setMessage] = useState("");
    const [sending, setSending] = useState(false);
    const [result, setResult] = useState<SupportRequestResult | null>(null);

    // Signed out, the home card offers sign-in and the website's form instead.
    if (isUserLoading || !user) return null;

    if (result?.status === "sent") {
        return (
            <section className={styles.section}>
                <span className={shared.sectionTitle}>{t("contactTitle")}</span>
                <FormInfo info={{ content: t("sent", { reference: result.reference, email: user.email }), isInfo: true }} />
                <div className={styles.inlineActions}>
                    <button className={shared.formBtn} onClick={() => setResult(null)}>
                        {t("sendAnother")}
                    </button>
                </div>
            </section>
        );
    }

    const onSubmit = async (e: FormEvent) => {
        e.preventDefault();
        setSending(true);
        setResult(null);
        const outcome = await sendSupportRequest({
            category,
            message,
            diagnostics: {
                build: buildId(),
                platform: platformLabel(),
                locale,
                projectId: projectId || undefined,
                userAgent: navigator.userAgent,
            },
        });
        if (outcome.status === "sent") setMessage("");
        setResult(outcome);
        setSending(false);
    };

    const categoryOptions = SUPPORT_CATEGORIES.map((value) => ({ value, label: t(`categories.${value}`) }));

    return (
        <section className={styles.section}>
            <span className={shared.sectionTitle}>{t("contactTitle")}</span>
            <p className={shared.helpText}>{t("contactHelp", { email: user.email })}</p>
            <form onSubmit={onSubmit} className={shared.settingsForm}>
                <div className={shared.formGroup}>
                    <label className={form.label}>{t("categoryLabel")}</label>
                    <Dropdown
                        value={category}
                        onChange={(value) => setCategory(value as SupportCategory)}
                        options={categoryOptions}
                        className={shared.input}
                    />
                </div>
                <div className={shared.formGroup}>
                    <label className={form.label} htmlFor="support-message">
                        {t("messageLabel")}
                    </label>
                    <textarea
                        id="support-message"
                        className={shared.textarea}
                        value={message}
                        onChange={(e) => setMessage(e.target.value)}
                        placeholder={t("messagePlaceholder")}
                        maxLength={SUPPORT_MESSAGE_MAX}
                        required
                    />
                    <p className={shared.helpText}>{t("diagnosticsNote")}</p>
                </div>
                {result?.status === "rate-limited" && <FormInfo info={{ content: t("rateLimited"), isError: true }} />}
                {result?.status === "error" && <FormInfo info={{ content: t("sendFailed"), isError: true }} />}
                <div className={shared.formActions}>
                    <button type="submit" className={shared.formBtn} disabled={sending || !message.trim()}>
                        <Send size={18} />
                        {sending ? t("sending") : t("send")}
                    </button>
                </div>
            </form>
        </section>
    );
};

type HelpView = { kind: "home" } | { kind: "contact" } | { kind: "article"; slug: string; anchor?: string };

/**
 * The dashboard's Help tab: a way to reach support up top, then the knowledge
 * base served from scenarly.com/help, read in place. The support form opens as
 * its own view and attaches the account and client details support needs.
 */
const HelpSettings = () => {
    const t = useTranslations("help");
    const appLocale = useLocale();
    const [overrideLocale, setOverrideLocale] = useState<HelpLocale | null>(null);
    const helpLocale = overrideLocale ?? resolveHelpLocale(appLocale);
    const [view, setView] = useState<HelpView>({ kind: "home" });
    const topRef = useRef<HTMLDivElement>(null);

    const show = (next: HelpView) => {
        setView(next);
        topRef.current?.scrollIntoView({ block: "start" });
    };
    const openArticle: OpenArticle = (slug, anchor) => show({ kind: "article", slug, anchor });
    const goHome = () => show({ kind: "home" });

    return (
        <div ref={topRef} className={styles.container}>
            {view.kind === "article" && (
                <ArticleView
                    key={`${helpLocale}:${view.slug}#${view.anchor ?? ""}`}
                    locale={helpLocale}
                    onLocaleChange={setOverrideLocale}
                    slug={view.slug}
                    anchor={view.anchor}
                    onOpen={openArticle}
                    onBack={goHome}
                />
            )}
            {/* Hidden rather than unmounted while away, so the article list keeps
                its place and a half-written support message survives a detour to
                read an article. */}
            <div className={styles.home} hidden={view.kind !== "home"}>
                <ContactCard onContact={() => show({ kind: "contact" })} />
                <ArticleList locale={helpLocale} onLocaleChange={setOverrideLocale} onOpen={openArticle} />
            </div>
            <div className={styles.contactView} hidden={view.kind !== "contact"}>
                <div className={styles.articleBar}>
                    <button className={styles.backBtn} onClick={goHome}>
                        <ArrowLeft size={16} />
                        {t("back")}
                    </button>
                </div>
                <SupportForm />
            </div>
        </div>
    );
};

export default HelpSettings;
