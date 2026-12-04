import Link from "next/link";
import { notFound } from "next/navigation";

import landing from "@components/home/Landing.module.css";
import HelpSearch from "@components/home/help/HelpSearch";
import HelpShell from "@components/home/help/HelpShell";
import styles from "@components/home/help/Help.module.css";
import { getHelpArticle, getHelpGroups, getHelpHeadings, helpPagePath, type HelpLocale } from "@lib/help";
import { HELP_UI } from "@lib/help-ui";

export function HelpIndexView({ locale = "en" }: { locale?: HelpLocale }) {
    const groups = getHelpGroups(locale);
    const ui = HELP_UI[locale];

    return (
        <HelpShell locale={locale} sidebarSearch={false}>
            <h1 className={styles.title}>{ui.pageTitle}</h1>
            <p className={landing.pageText}>
                {ui.introBeforeContact}
                <Link href="/contact">{ui.contactLinkText}</Link>
                {ui.introAfterContact}
            </p>

            <HelpSearch variant="hero" locale={locale} />

            {/* Hidden while search results show (see .indexSections in Help.module.css). */}
            <div className={styles.indexSections}>
                {groups.map(([category, articles]) => (
                    <section key={category}>
                        <h2 className={landing.pageSectionTitle}>{category}</h2>
                        <div className={styles.list}>
                            {articles.map((article) => (
                                <Link
                                    key={article.slug}
                                    href={helpPagePath(locale, article.slug)}
                                    className={styles.item}
                                >
                                    <span className={styles.itemTitle}>{article.title}</span>
                                    {article.summary && <span className={styles.itemSummary}>{article.summary}</span>}
                                </Link>
                            ))}
                        </div>
                    </section>
                ))}
            </div>
        </HelpShell>
    );
}

export function HelpArticleView({ slug, locale = "en" }: { slug: string; locale?: HelpLocale }) {
    const article = getHelpArticle(slug, locale);
    if (!article) notFound();

    return (
        <HelpShell locale={locale} currentSlug={slug} headings={getHelpHeadings(slug, locale)}>
            <p className={styles.eyebrow}>{article.category}</p>
            <h1 className={styles.title}>{article.title}</h1>
            {/* Built from our own Markdown at build time. */}
            <article className={styles.prose} dangerouslySetInnerHTML={{ __html: article.html }} />
        </HelpShell>
    );
}
