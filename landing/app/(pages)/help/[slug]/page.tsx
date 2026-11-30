import { Metadata } from "next";
import { notFound } from "next/navigation";

import HelpShell from "@components/home/help/HelpShell";
import styles from "@components/home/help/Help.module.css";
import { getHelpArticle, getHelpHeadings, getHelpSlugs } from "@lib/help";

export const dynamicParams = false;

export function generateStaticParams() {
    return getHelpSlugs().map((slug) => ({ slug }));
}

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const article = getHelpArticle((await params).slug);
    return article ? { title: `${article.title} | Scenarly® Help`, description: article.summary || undefined } : {};
}

export default async function HelpArticlePage({ params }: Props) {
    const { slug } = await params;
    const article = getHelpArticle(slug);
    if (!article) notFound();

    return (
        <HelpShell currentSlug={slug} headings={getHelpHeadings(slug)}>
            <p className={styles.eyebrow}>{article.category}</p>
            <h1 className={styles.title}>{article.title}</h1>
            {/* Built from our own Markdown at build time. */}
            <article className={styles.prose} dangerouslySetInnerHTML={{ __html: article.html }} />
        </HelpShell>
    );
}
