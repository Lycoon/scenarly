import { getHelpSearchIndex } from "@lib/help";

// Written to out/help/search-index.json by the static export, and fetched by the
// /help search box the first time it's used (see HelpSearch). Same origin as the
// pages, so it needs no CORS header.
export const dynamic = "force-static";

export function GET() {
    return Response.json(getHelpSearchIndex());
}
