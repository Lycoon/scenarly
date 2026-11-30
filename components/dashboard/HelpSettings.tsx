"use client";

import { FormEvent, MouseEvent, useContext, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { useLocale, useTranslations } from "next-intl";
import {
    ArrowLeft,
    BookOpen,
    ChevronRight,
    CircleAlert,
    ExternalLink,
    Loader2,
    LogIn,
    MessageCircle,
    RotateCw,
    Send,
    WifiOff,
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
    HelpArticleMissingError,
    HelpArticleSummary,
    helpPageUrl,
    prepareArticleHtml,
    readCachedArticle,
    readCachedIndex,
} from "@src/lib/help/help-content";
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

const ArticleList = ({ onOpen }: { onOpen: (slug: string) => void }) => {
    const t = useTranslations("help");
    // Read once per mount: SWR shows it straight away and revalidates behind it.
    const [cached] = useState(readCachedIndex);
    const {
        data: index,
        error,
        isLoading,
        isValidating,
        mutate,
    } = useSWR("help:index", fetchHelpIndex, {
        fallbackData: cached,
        revalidateOnFocus: false,
        onSuccess: cacheIndex,
    });

    let body;
    if (index && index.articles.length > 0) {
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
            <span className={shared.sectionTitle}>{t("articlesTitle")}</span>
            {body}
            <div className={styles.card}>
                <ExternalAnchor href={helpPageUrl()} className={styles.linkRow}>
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

const ArticleView = ({ slug, onOpen, onBack }: { slug: string; onOpen: (slug: string) => void; onBack: () => void }) => {
    const t = useTranslations("help");
    const cached = useMemo(() => readCachedArticle(slug), [slug]);
    const { data: article, error, isLoading } = useSWR(`help:article:${slug}`, () => fetchHelpArticle(slug), {
        fallbackData: cached,
        revalidateOnFocus: false,
        onSuccess: cacheArticle,
        onError: (err) => {
            if (err instanceof HelpArticleMissingError) forgetArticle(slug);
        },
    });
    const missing = error instanceof HelpArticleMissingError;

    // Sanitizing is async (DOMPurify loads on demand), so it runs through SWR as
    // well, keyed on the HTML it was given.
    const { data: html } = useSWR(article && !missing ? ["help:html", article.html] : null, ([, raw]) =>
        prepareArticleHtml(raw),
    );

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
                    <div className={styles.prose} onClick={onContentClick} dangerouslySetInnerHTML={{ __html: html }} />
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
                {!missing && (
                    <ExternalAnchor href={helpPageUrl(slug)} className={styles.externalLink}>
                        {t("openInBrowser")}
                        <ExternalLink size={14} />
                    </ExternalAnchor>
                )}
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

type HelpView = { kind: "home" } | { kind: "contact" } | { kind: "article"; slug: string };

/**
 * The dashboard's Help tab: a way to reach support up top, then the knowledge
 * base served from scenarly.com/help, read in place. The support form opens as
 * its own view and attaches the account and client details support needs.
 */
const HelpSettings = () => {
    const t = useTranslations("help");
    const [view, setView] = useState<HelpView>({ kind: "home" });
    const topRef = useRef<HTMLDivElement>(null);

    const show = (next: HelpView) => {
        setView(next);
        topRef.current?.scrollIntoView({ block: "start" });
    };
    const openArticle = (slug: string) => show({ kind: "article", slug });
    const goHome = () => show({ kind: "home" });

    return (
        <div ref={topRef} className={styles.container}>
            {view.kind === "article" && (
                <ArticleView key={view.slug} slug={view.slug} onOpen={openArticle} onBack={goHome} />
            )}
            {/* Hidden rather than unmounted while away, so the article list keeps
                its place and a half-written support message survives a detour to
                read an article. */}
            <div className={styles.home} hidden={view.kind !== "home"}>
                <ContactCard onContact={() => show({ kind: "contact" })} />
                <ArticleList onOpen={openArticle} />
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
