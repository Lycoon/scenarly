import { Metadata } from "next";
import Link from "next/link";

import landing from "@components/home/Landing.module.css";
import HelpSearch from "@components/home/help/HelpSearch";
import HelpShell from "@components/home/help/HelpShell";
import styles from "@components/home/help/Help.module.css";
import { getHelpGroups } from "@lib/help";

export const metadata: Metadata = {
    title: "Help | Scenarly®",
    description: "Guides and answers for writing with Scenarly.",
};

export default function HelpPage() {
    const groups = getHelpGroups();

    return (
        <HelpShell sidebarSearch={false}>
            <h1 className={styles.title}>Help</h1>
            <p className={landing.pageText}>
                Guides and answers for writing with Scenarly. Can&apos;t find what you need? Open Settings &gt; Help in
                the app to send us a request, or use the <Link href="/contact">contact form</Link>.
            </p>

            <HelpSearch variant="hero" />

            {/* Hidden while search results show (see .indexSections in Help.module.css). */}
            <div className={styles.indexSections}>
                {groups.map(([category, articles]) => (
                    <section key={category}>
                        <h2 className={landing.pageSectionTitle}>{category}</h2>
                        <div className={styles.list}>
                            {articles.map((article) => (
                                <Link key={article.slug} href={`/help/${article.slug}`} className={styles.item}>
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
