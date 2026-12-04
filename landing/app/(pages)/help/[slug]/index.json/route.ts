import { notFound } from "next/navigation";

import { HELP_LOCALES, getHelpIndex, isHelpLocale } from "@lib/help";

export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
    return HELP_LOCALES.filter((locale) => locale !== "en").map((slug) => ({ slug }));
}

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
    const { slug: locale } = await params;
    if (!isHelpLocale(locale) || locale === "en") notFound();

    return Response.json(getHelpIndex(locale), { headers: { "Access-Control-Allow-Origin": "*" } });
}
