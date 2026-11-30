import { getHelpArticle, getHelpSlugs } from "@lib/help";

// One out/help/articles/<slug>.json per article (see index.json/route.ts for
// the CORS header). Only the slugs the build knows exist; anything else is a
// 404 from nginx, which the app reads as "article no longer available".
export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
    return getHelpSlugs().map((slug) => ({ file: `${slug}.json` }));
}

export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
    const { file } = await params;
    const article = getHelpArticle(file.replace(/\.json$/, ""));
    if (!article) return new Response("Not found", { status: 404 });
    return Response.json(article, { headers: { "Access-Control-Allow-Origin": "*" } });
}
