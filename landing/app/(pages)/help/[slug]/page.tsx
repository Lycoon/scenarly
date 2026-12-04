import { Metadata } from "next";

import { HelpArticleView, HelpIndexView } from "@components/home/help/HelpViews";
import { HELP_LOCALES, getHelpArticle, getHelpSlugs, isHelpLocale } from "@lib/help";
import { HELP_UI } from "@lib/help-ui";

export const dynamicParams = false;

export function generateStaticParams() {
    return [
        ...getHelpSlugs("en").map((slug) => ({ slug })),
        ...HELP_LOCALES.filter((locale) => locale !== "en").map((slug) => ({ slug })),
    ];
}

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const { slug } = await params;
    if (isHelpLocale(slug) && slug !== "en") {
        const ui = HELP_UI[slug];
        return { title: `${ui.pageTitle} | Scenarly®`, description: ui.pageDescription };
    }
    const article = getHelpArticle(slug, "en");
    return article ? { title: HELP_UI.en.pageTitleTemplate(article.title), description: article.summary || undefined } : {};
}

export default async function HelpSlugPage({ params }: Props) {
    const { slug } = await params;
    if (isHelpLocale(slug) && slug !== "en") {
        return <HelpIndexView locale={slug} />;
    }
    return <HelpArticleView slug={slug} locale="en" />;
}
