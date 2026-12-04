import Link from "next/link";
import { ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";

import Footer from "@components/home/Footer";
import landing from "@components/home/Landing.module.css";
import { getHelpGroups, helpBasePath, helpPagePath, type HelpHeading, type HelpLocale } from "@lib/help";
import { HELP_UI } from "@lib/help-ui";
import HelpLanguageSwitcher from "./HelpLanguageSwitcher";
import HelpNavTracker from "./HelpNavTracker";
import HelpSearch from "./HelpSearch";
import styles from "./Help.module.css";

type Props = {
    /** Language of the rendered help page. */
    locale?: HelpLocale;
    /** The article being read, highlighted in the list; none on the /help index. */
    currentSlug?: string;
    /** The current article's sections, for the "On this page" outline. */
    headings?: HelpHeading[];
    /** False where the page shows its own, larger search box (the /help index). */
    sidebarSearch?: boolean;
    children: ReactNode;
};

/**
 * Every section of the knowledge base as a collapsible group of its articles.
 * Only the group holding the current article starts open, so arriving on a
 * page shows a short list of section names rather than every article at once.
 * Native <details>, so opening and closing needs no script.
 *
 * Rendered twice by HelpShell, once as the pinned desktop sidebar and once
 * inside the phone disclosure, so both stay the same list.
 */
const HelpNav = ({ locale, currentSlug }: { locale: HelpLocale; currentSlug?: string }) => {
    const ui = HELP_UI[locale];
    return (
        <nav aria-label={ui.pageTitle} className={styles.nav}>
            <Link
                href={helpBasePath(locale)}
                className={`${styles.navHome} ${currentSlug ? "" : styles.navActive}`}
            >
                {ui.allTopics}
            </Link>
            {getHelpGroups(locale).map(([category, articles]) => {
                const holdsCurrent = articles.some((a) => a.slug === currentSlug);
                return (
                    <details key={category} className={styles.navGroup} open={holdsCurrent}>
                        <summary className={`${styles.navGroupLabel} ${holdsCurrent ? styles.navGroupCurrent : ""}`}>
                            <ChevronRight size={14} className={styles.navGroupChevron} aria-hidden />
                            {category}
                        </summary>
                        <ul className={styles.navList}>
                            {articles.map((article) => {
                                const isCurrent = article.slug === currentSlug;
                                return (
                                    <li key={article.slug}>
                                        <Link
                                            href={helpPagePath(locale, article.slug)}
                                            className={`${styles.navLink} ${isCurrent ? styles.navActive : ""}`}
                                            aria-current={isCurrent ? "page" : undefined}
                                        >
                                            {article.title}
                                        </Link>
                                    </li>
                                );
                            })}
                        </ul>
                    </details>
                );
            })}
        </nav>
    );
};

/** The current article's sections, beside the article on wide screens. */
const HelpOutline = ({ headings, label }: { headings: HelpHeading[]; label: string }) => (
    <nav aria-label={label} className={styles.outline} data-help-outline>
        <p className={styles.outlineLabel}>{label}</p>
        <ul className={styles.outlineList}>
            {headings.map((heading) => (
                <li key={heading.id}>
                    <a href={`#${heading.id}`} className={styles.outlineLink}>
                        {heading.text}
                    </a>
                </li>
            ))}
        </ul>
    </nav>
);

/**
 * The frame of every /help page: the topic list down the left, the page in the
 * middle and, on screens wide enough for it, the article's own outline on the
 * right. Both side columns stay pinned while the page scrolls. On a phone the
 * topic list folds into a "Browse help" disclosure above the content, and the
 * outline is left out: the headings are right there as you scroll.
 */
export default function HelpShell({
    locale = "en",
    currentSlug,
    headings = [],
    sidebarSearch = true,
    children,
}: Props) {
    const hasOutline = headings.length > 1;
    const ui = HELP_UI[locale];

    return (
        <div className={`${landing.pageWrapper} ${landing.scrollable}`}>
            <div className={landing.gradientBackground}></div>
            <div className={styles.shell}>
                <aside className={styles.sidebar} data-help-sidebar>
                    {sidebarSearch && <HelpSearch locale={locale} />}
                    <HelpNav locale={locale} currentSlug={currentSlug} />
                </aside>

                <div className={styles.content}>
                    <div className={styles.contentTopBar}>
                        <HelpLanguageSwitcher locale={locale} currentSlug={currentSlug} />
                    </div>
                    {sidebarSearch && (
                        <div className={styles.mobileSearch}>
                            <HelpSearch locale={locale} />
                        </div>
                    )}
                    <details className={styles.mobileNav}>
                        <summary className={styles.mobileNavToggle}>
                            {ui.browseHelp}
                            <ChevronDown size={18} className={styles.mobileNavChevron} />
                        </summary>
                        <HelpNav locale={locale} currentSlug={currentSlug} />
                    </details>
                    {children}
                </div>

                {hasOutline && (
                    <aside className={styles.outlineRail}>
                        <HelpOutline headings={headings} label={ui.onThisPage} />
                    </aside>
                )}
                <HelpNavTracker
                    sidebarSelector="[data-help-sidebar]"
                    outlineSelector="[data-help-outline]"
                    activeClass={styles.outlineActive}
                />
            </div>
            <Footer />
        </div>
    );
}
