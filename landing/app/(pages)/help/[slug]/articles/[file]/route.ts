import { notFound } from "next/navigation";

import { HELP_LOCALES, getHelpArticle, getHelpSlugs, isHelpLocale } from "@lib/help";

export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
    return HELP_LOCALES.filter((locale) => locale !== "en").flatMap((locale) =>
        getHelpSlugs(locale).map((article) => ({ slug: locale, file: `${article}.json` })),
    );
}

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string; file: string }> }) {
    const { slug: locale, file } = await params;
    if (!isHelpLocale(locale) || locale === "en") notFound();

    const article = getHelpArticle(file.replace(/\.json$/, ""), locale);
    if (!article) return new Response("Not found", { status: 404 });
    return Response.json(article, { headers: { "Access-Control-Allow-Origin": "*" } });
}
