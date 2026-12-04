import { Metadata } from "next";
import { notFound } from "next/navigation";

import { HelpArticleView } from "@components/home/help/HelpViews";
import { HELP_LOCALES, getHelpArticle, getHelpSlugs, isHelpLocale } from "@lib/help";
import { HELP_UI } from "@lib/help-ui";

export const dynamicParams = false;

export function generateStaticParams() {
    return HELP_LOCALES.filter((locale) => locale !== "en").flatMap((locale) =>
        getHelpSlugs(locale).map((article) => ({ slug: locale, article })),
    );
}

type Props = { params: Promise<{ slug: string; article: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const { slug: locale, article: articleSlug } = await params;
    if (!isHelpLocale(locale) || locale === "en") return {};
    const article = getHelpArticle(articleSlug, locale);
    return article
        ? { title: HELP_UI[locale].pageTitleTemplate(article.title), description: article.summary || undefined }
        : {};
}

export default async function HelpLocalizedArticlePage({ params }: Props) {
    const { slug: locale, article } = await params;
    if (!isHelpLocale(locale) || locale === "en") notFound();

    return <HelpArticleView slug={article} locale={locale} />;
}
